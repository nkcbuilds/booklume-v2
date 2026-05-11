/**
 * useBookStream - Polls canonical book artifacts from the backend.
 *
 * The name is preserved for compatibility with the existing reader component.
 *
 * Fix: token is now refreshed on every poll cycle via `apiGet` instead of
 * being captured once at stream start (stale-token bug).
 */

import { useState, useCallback, useRef } from 'react';
import { apiGet, ApiError } from '../lib/api';

export interface InlineImage {
    imageUrl: string;
    imagePrompt: string;
    isLoading: boolean;
    layout?: 'inline' | 'hero';
    insertAfterParagraph?: number;
    placementMode?: string;
}

export interface BookPage {
    pageNumber: number;
    textContent: string;
    renderText?: string;
    imageUrl?: string;
    imagePrompt?: string;
    imageStatus?: string;
    imageLayout?: 'inline' | 'hero';
    imageInsertAfterParagraph?: number;
    imagePlacementMode?: string;
    chapterId?: string | null;
    sceneIds?: string[];
    paragraphs?: string[];
    hasInlineImage?: boolean;
    inlineImage?: InlineImage;
}

export interface BookContent {
    fullText: string;
    images: Array<{
        pdfPage: number;
        imageUrl?: string;
        imagePrompt: string;
        isLoading: boolean;
    }>;
    pdfPages: BookPage[];
}

export interface BookCapabilities {
    read?: 'pending' | 'ready';
    chat?: 'pending' | 'ready';
    images?: 'pending' | 'partial' | 'ready' | 'error';
    audio?: 'pending' | 'starter_ready' | 'partial' | 'ready' | 'error';
}

export interface BookFeatureState {
    reader_ready?: boolean;
    analysis_ready?: boolean;
    chat_ready?: boolean;
    images_ready?: boolean;
    audio_starter_ready?: boolean;
}

export interface PipelinePhaseState {
    status?: string;
    progress?: number;
    started_at?: string | null;
    finished_at?: string | null;
    error?: string | null;
}

export interface BookPipelineStatus {
    lifecycle_status: string;
    reader_ready: boolean;
    visible_page_count: number;
    page_count: number;
    capabilities: BookCapabilities;
    feature_state?: BookFeatureState;
    phases: Record<string, PipelinePhaseState>;
    active_jobs: Array<{ job_id: string; job_type: string; status: string; priority: string; attempt: number }>;
    last_error?: string | null;
}

export interface UseBookStreamReturn {
    pages: BookPage[];
    bookContent: BookContent;
    currentPage: number;
    isStreaming: boolean;
    error: string | null;
    progress: number;
    totalPdfPages: number;
    status: BookPipelineStatus | null;
    startStream: (bookId: string) => Promise<void>;
    stopStream: () => void;
    retryStream: () => void;
}

function buildBookContent(pages: BookPage[]): BookContent {
    return {
        fullText: pages.map((page) => page.textContent).join('\n\n'),
        images: pages
            .filter((page) => page.imageStatus)
            .map((page) => ({
                pdfPage: page.pageNumber,
                imageUrl: page.imageUrl,
                imagePrompt: page.imagePrompt || '',
                isLoading: page.imageStatus !== 'generated',
            })),
        pdfPages: pages,
    };
}

function normalizePages(data: any[]): BookPage[] {
    return data.map((page) => ({
        pageNumber: page.pageNumber,
        textContent: page.textContent || '',
        renderText: page.renderText || page.textContent || '',
        imageUrl: page.imageUrl || undefined,
        imagePrompt: page.imagePrompt || undefined,
        imageStatus: page.imageStatus || undefined,
        imageLayout: page.imageLayout || undefined,
        imageInsertAfterParagraph: typeof page.imageInsertAfterParagraph === 'number' ? page.imageInsertAfterParagraph : undefined,
        imagePlacementMode: page.imagePlacementMode || undefined,
        chapterId: page.chapterId || null,
        sceneIds: page.sceneIds || [],
        paragraphs: page.paragraphs || [],
        hasInlineImage: Boolean(page.imageUrl || page.imageStatus),
        inlineImage: page.imageUrl || page.imageStatus
            ? {
                imageUrl: page.imageUrl || '',
                imagePrompt: page.imagePrompt || '',
                isLoading: page.imageStatus !== 'generated',
                layout: page.imageLayout || 'inline',
                insertAfterParagraph: typeof page.imageInsertAfterParagraph === 'number' ? page.imageInsertAfterParagraph : 0,
                placementMode: page.imagePlacementMode || 'between_paragraphs',
            }
            : undefined,
    }));
}

const LEGACY_LIFECYCLE_STATUS_MAP: Record<string, string> = {
    fully_enriched: 'complete',
    ready: 'complete',
    error: 'failed',
};

function normalizeLifecycleStatus(lifecycleStatus?: string, legacyStatus?: string): string {
    const raw = (lifecycleStatus || legacyStatus || 'uploaded').toLowerCase();
    return LEGACY_LIFECYCLE_STATUS_MAP[raw] || raw;
}

export function useBookStream(): UseBookStreamReturn {
    const [pages, setPages] = useState<BookPage[]>([]);
    const [bookContent, setBookContent] = useState<BookContent>({
        fullText: '',
        images: [],
        pdfPages: [],
    });
    const [currentPage, setCurrentPage] = useState(0);
    const [isStreaming, setIsStreaming] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [progress, setProgress] = useState(0);
    const [totalPdfPages, setTotalPdfPages] = useState(0);
    const [status, setStatus] = useState<BookPipelineStatus | null>(null);

    const pollTimeoutRef = useRef<number | null>(null);
    const stoppedRef = useRef(false);
    const runIdRef = useRef(0);
    const errorCountRef = useRef(0);
    const lastBookIdRef = useRef<string | null>(null);
    const MAX_RETRIES = 10;
    const MAX_COMPLETE_NO_PAGES_POLLS = 5;
    const completeNoPagesCountRef = useRef(0);

    const stopStream = useCallback(() => {
        stoppedRef.current = true;
        setIsStreaming(false);
        if (pollTimeoutRef.current) {
            window.clearTimeout(pollTimeoutRef.current);
            pollTimeoutRef.current = null;
        }
    }, []);

    const startStream = useCallback(async (bookId: string) => {
        stopStream();
        stoppedRef.current = false;
        errorCountRef.current = 0;
        completeNoPagesCountRef.current = 0;
        lastBookIdRef.current = bookId;
        const thisRunId = ++runIdRef.current;
        setIsStreaming(true);
        setError(null);
        setPages([]);
        setBookContent({ fullText: '', images: [], pdfPages: [] });
        setCurrentPage(0);
        setProgress(0);
        setTotalPdfPages(0);
        setStatus(null);

        const fetchArtifacts = async () => {
            if (stoppedRef.current || runIdRef.current !== thisRunId) return;

            try {
                // Fresh token is obtained per call by apiGet — no stale-token risk.
                const [statusData, pageData] = await Promise.all([
                    apiGet<any>(`/api/books/${bookId}/status`),
                    apiGet<{ pages: any[] }>(`/api/books/${bookId}/pages`),
                ]);

                // Success — reset error counter
                errorCountRef.current = 0;
                setError(null);

                const normalizedPages = normalizePages(pageData.pages || []);
                setPages(normalizedPages);
                setBookContent(buildBookContent(normalizedPages));
                setTotalPdfPages(statusData.page_count || normalizedPages.length);
                setCurrentPage(normalizedPages.length > 0 ? normalizedPages[normalizedPages.length - 1].pageNumber : 0);

                const lifecycleStatus = normalizeLifecycleStatus(statusData.lifecycle_status, statusData.status);
                const featureState = statusData.feature_state || {};
                const readerReady = typeof statusData.reader_ready === 'boolean'
                    ? statusData.reader_ready
                    : Boolean(
                        featureState.reader_ready
                        || ['reader_ready', 'enriching', 'complete'].includes(lifecycleStatus)
                    );

                const nextStatus: BookPipelineStatus = {
                    lifecycle_status: lifecycleStatus,
                    reader_ready: readerReady,
                    visible_page_count: statusData.visible_page_count || normalizedPages.length,
                    page_count: statusData.page_count || normalizedPages.length,
                    capabilities: statusData.capabilities || {},
                    feature_state: featureState,
                    phases: statusData.phases || {},
                    active_jobs: statusData.active_jobs || [],
                    last_error: statusData.last_error || null,
                };
                setStatus(nextStatus);

                const phaseProgress = Object.values(nextStatus.phases || {}).reduce<number>((best, phase) => {
                    const p = phase as PipelinePhaseState;
                    const progressValue = typeof p.progress === 'number' ? p.progress : 0;
                    return Math.max(best, progressValue);
                }, 0);
                const visibleProgress = nextStatus.page_count > 0
                    ? Math.round((nextStatus.visible_page_count / nextStatus.page_count) * 100)
                    : 0;
                const nextProgress = lifecycleStatus === 'complete'
                    ? 100
                    : Math.max(visibleProgress, phaseProgress);
                setProgress(nextProgress);

                // Keep polling if book processing is still in progress,
                // OR if status is complete but we have no pages yet (race condition)
                const processingDone = ['complete', 'failed', 'error'].includes(lifecycleStatus);
                const hasPages = normalizedPages.length > 0;
                if (!hasPages && lifecycleStatus === 'complete') {
                    completeNoPagesCountRef.current += 1;
                } else {
                    completeNoPagesCountRef.current = 0;
                }
                const shouldContinue = !processingDone || (
                    !hasPages && lifecycleStatus === 'complete' && completeNoPagesCountRef.current < MAX_COMPLETE_NO_PAGES_POLLS
                );
                setIsStreaming(shouldContinue);

                if (shouldContinue && !stoppedRef.current) {
                    pollTimeoutRef.current = window.setTimeout(fetchArtifacts, 2000);
                } else if (!shouldContinue && !hasPages && lifecycleStatus === 'complete') {
                    setError('Book processing reported complete but no pages were found.');
                }
            } catch (err: unknown) {
                // No token yet — not an error, just not ready.
                if (err instanceof ApiError && err.status === 401) {
                    setError(null);
                    setIsStreaming(false);
                    return;
                }

                errorCountRef.current += 1;

                if (errorCountRef.current < MAX_RETRIES && !stoppedRef.current) {
                    // Retry with backoff: 2s, 3s, 4s, 5s, 5s...
                    const delay = Math.min(2000 + errorCountRef.current * 1000, 5000);
                    console.warn(`[useBookStream] Poll error (attempt ${errorCountRef.current}/${MAX_RETRIES}), retrying in ${delay}ms`, err);
                    pollTimeoutRef.current = window.setTimeout(fetchArtifacts, delay);
                } else {
                    const message = err instanceof Error ? err.message : 'Failed to load book';
                    setError(message);
                    setIsStreaming(false);
                }
            }
        };

        await fetchArtifacts();
    }, [stopStream]);

    const retryStream = useCallback(() => {
        if (lastBookIdRef.current) {
            startStream(lastBookIdRef.current);
        }
    }, [startStream]);

    return {
        pages,
        bookContent,
        currentPage,
        isStreaming,
        error,
        progress,
        totalPdfPages,
        status,
        startStream,
        stopStream,
        retryStream,
    };
}
