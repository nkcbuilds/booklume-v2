/**
 * useBookStream - Polls canonical book artifacts from the backend.
 *
 * The name is preserved for compatibility with the existing reader component.
 */

import { useState, useCallback, useRef } from 'react';
import { getAuthToken } from '../lib/firebase';

const FASTAPI_URL = (import.meta as unknown as { env: Record<string, string> }).env.VITE_FASTAPI_URL || 'http://localhost:8000';

export interface InlineImage {
    imageUrl: string;
    imagePrompt: string;
    isLoading: boolean;
}

export interface BookPage {
    pageNumber: number;
    textContent: string;
    renderText?: string;
    imageUrl?: string;
    imagePrompt?: string;
    imageStatus?: string;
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

export interface UseBookStreamReturn {
    pages: BookPage[];
    bookContent: BookContent;
    currentPage: number;
    isStreaming: boolean;
    error: string | null;
    progress: number;
    totalPdfPages: number;
    startStream: (bookId: string) => Promise<void>;
    stopStream: () => void;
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
        chapterId: page.chapterId || null,
        sceneIds: page.sceneIds || [],
        paragraphs: page.paragraphs || [],
        hasInlineImage: Boolean(page.imageUrl || page.imageStatus),
        inlineImage: page.imageUrl || page.imageStatus
            ? {
                imageUrl: page.imageUrl || '',
                imagePrompt: page.imagePrompt || '',
                isLoading: page.imageStatus !== 'generated',
            }
            : undefined,
    }));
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

    const pollTimeoutRef = useRef<number | null>(null);
    const stoppedRef = useRef(false);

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
        setIsStreaming(true);
        setError(null);
        setPages([]);
        setBookContent({ fullText: '', images: [], pdfPages: [] });
        setCurrentPage(0);
        setProgress(0);
        setTotalPdfPages(0);

        const token = await getAuthToken();
        if (!token) {
            setError(null);
            setIsStreaming(false);
            return;
        }

        const fetchArtifacts = async () => {
            if (stoppedRef.current) return;

            try {
                const [statusResponse, pagesResponse] = await Promise.all([
                    fetch(`${FASTAPI_URL}/api/books/${bookId}/status`, {
                        headers: { Authorization: `Bearer ${token}` },
                    }),
                    fetch(`${FASTAPI_URL}/api/books/${bookId}/pages`, {
                        headers: { Authorization: `Bearer ${token}` },
                    }),
                ]);

                if (!statusResponse.ok) {
                    throw new Error('Failed to load book status');
                }
                if (!pagesResponse.ok) {
                    throw new Error('Failed to load book pages');
                }

                const statusData = await statusResponse.json();
                const pageData = await pagesResponse.json();

                const normalizedPages = normalizePages(pageData.pages || []);
                setPages(normalizedPages);
                setBookContent(buildBookContent(normalizedPages));
                setTotalPdfPages(statusData.page_count || normalizedPages.length);
                setCurrentPage(normalizedPages.length > 0 ? normalizedPages[normalizedPages.length - 1].pageNumber : 0);

                const stages = Object.values(statusData.processing_stages || {}) as Array<{ status?: string }>;
                const completed = stages.filter((stage) => stage.status === 'completed').length;
                const inProgress = stages.some((stage) => stage.status === 'in_progress');
                const nextProgress = stages.length
                    ? Math.round(((completed + (inProgress ? 0.5 : 0)) / stages.length) * 100)
                    : 100;
                setProgress(statusData.status === 'fully_enriched' ? 100 : nextProgress);

                const shouldContinue = !['fully_enriched', 'failed'].includes(statusData.status);
                setIsStreaming(shouldContinue);

                if (shouldContinue && !stoppedRef.current) {
                    pollTimeoutRef.current = window.setTimeout(fetchArtifacts, 2000);
                }
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : 'Failed to load book';
                setError(message);
                setIsStreaming(false);
            }
        };

        await fetchArtifacts();
    }, [stopStream]);

    return {
        pages,
        bookContent,
        currentPage,
        isStreaming,
        error,
        progress,
        totalPdfPages,
        startStream,
        stopStream,
    };
}
