/**
 * useTranslation - Hook for managing book translations.
 *
 * Fix: polling is now tracked via a ref and properly cancelled on
 * unmount and on new translation requests. Previously, `setTimeout`
 * chains were fire-and-forget with no cleanup.
 */

import { useState, useCallback, useRef, useEffect } from 'react';
import { apiGet, apiPost, ApiError } from '../lib/api';

export interface TranslationStatus {
    book_id: string;
    target_language: string;
    status: 'not_started' | 'translating' | 'completed' | 'error';
    translated_pages: number;
    total_pages: number;
}

export interface TranslatedPage {
    pageNumber: number;
    textContent: string;
}

export interface UseTranslationReturn {
    isTranslating: boolean;
    translationStatus: TranslationStatus | null;
    translatedPages: TranslatedPage[];
    currentLanguage: string;
    error: string | null;
    translateBook: (bookId: string, targetLanguage: string) => Promise<void>;
    getTranslatedPages: (bookId: string, language: string) => Promise<TranslatedPage[]>;
    checkStatus: (bookId: string, language: string) => Promise<TranslationStatus>;
    setCurrentLanguage: (language: string) => void;
    clearTranslation: () => void;
}

export function useTranslation(): UseTranslationReturn {
    const [isTranslating, setIsTranslating] = useState(false);
    const [translationStatus, setTranslationStatus] = useState<TranslationStatus | null>(null);
    const [translatedPages, setTranslatedPages] = useState<TranslatedPage[]>([]);
    const [currentLanguage, setCurrentLanguage] = useState('en');
    const [error, setError] = useState<string | null>(null);

    // Ref to the active poll timeout so we can cancel it.
    const pollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    // Track whether the hook is still mounted.
    const mountedRef = useRef(true);
    // Monotonic request counter to ignore stale async responses.
    const requestIdRef = useRef(0);

    /** Cancel any in-flight polling chain. */
    const cancelPolling = useCallback(() => {
        if (pollTimeoutRef.current !== null) {
            clearTimeout(pollTimeoutRef.current);
            pollTimeoutRef.current = null;
        }
    }, []);

    // Cleanup on unmount — cancel any running poll chain.
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            cancelPolling();
        };
    }, [cancelPolling]);

    const checkStatus = useCallback(async (bookId: string, language: string): Promise<TranslationStatus> => {
        return apiGet<TranslationStatus>(
            `/api/books/${bookId}/translations/${language}/status`,
        );
    }, []);

    const getTranslatedPages = useCallback(async (bookId: string, language: string): Promise<TranslatedPage[]> => {
        try {
            const data = await apiGet<{ pages: TranslatedPage[] }>(
                `/api/books/${bookId}/translations/${language}/pages`,
            );
            return data.pages || [];
        } catch (err) {
            if (err instanceof ApiError && err.status === 404) {
                return [];
            }
            throw err;
        }
    }, []);

    const pollTranslationStatus = useCallback((bookId: string, language: string) => {
        // Cancel any existing poll before starting a new one.
        cancelPolling();

        const thisRequestId = ++requestIdRef.current;
        let lastFetchedCount = 0;

        const poll = async () => {
            if (!mountedRef.current || requestIdRef.current !== thisRequestId) return;

            try {
                const status = await checkStatus(bookId, language);
                if (!mountedRef.current || requestIdRef.current !== thisRequestId) return;
                setTranslationStatus(status);

                // Fetch new pages if more have been translated
                if (status.translated_pages > lastFetchedCount) {
                    const pages = await getTranslatedPages(bookId, language);
                    if (!mountedRef.current || requestIdRef.current !== thisRequestId) return;
                    setTranslatedPages(pages);
                    lastFetchedCount = status.translated_pages;
                }

                if (status.status === 'completed') {
                    // Final fetch to ensure we have all pages
                    const pages = await getTranslatedPages(bookId, language);
                    if (!mountedRef.current || requestIdRef.current !== thisRequestId) return;
                    setTranslatedPages(pages);
                    setIsTranslating(false);
                } else if (status.status === 'error') {
                    setError('Translation failed');
                    setIsTranslating(false);
                } else {
                    // Continue polling — schedule next tick and track the timeout.
                    pollTimeoutRef.current = setTimeout(poll, 1500);
                }
            } catch (err) {
                if (!mountedRef.current) return;
                console.error('Polling error:', err);
                // Retry with backoff.
                pollTimeoutRef.current = setTimeout(poll, 3000);
            }
        };

        poll();
    }, [cancelPolling, checkStatus, getTranslatedPages]);

    const translateBook = useCallback(async (bookId: string, targetLanguage: string) => {
        // Cancel any running poll from a previous translation request.
        cancelPolling();

        if (targetLanguage === 'en') {
            // Revert to original
            setTranslatedPages([]);
            setCurrentLanguage('en');
            setTranslationStatus(null);
            setIsTranslating(false);
            setError(null);
            return;
        }

        setIsTranslating(true);
        setError(null);

        try {
            // Start translation
            const status = await apiPost<TranslationStatus>(
                `/api/books/${bookId}/translate`,
                { target_language: targetLanguage },
            );
            if (!mountedRef.current) return;

            setTranslationStatus(status);
            setCurrentLanguage(targetLanguage);

            // If already completed, fetch pages immediately
            if (status.status === 'completed') {
                const pages = await getTranslatedPages(bookId, targetLanguage);
                if (!mountedRef.current) return;
                setTranslatedPages(pages);
                setIsTranslating(false);
            } else {
                // Poll for completion
                pollTranslationStatus(bookId, targetLanguage);
            }
        } catch (err: unknown) {
            if (!mountedRef.current) return;
            setError(err instanceof Error ? err.message : 'Translation failed');
            setIsTranslating(false);
        }
    }, [cancelPolling, getTranslatedPages, pollTranslationStatus]);

    const clearTranslation = useCallback(() => {
        cancelPolling();
        setTranslatedPages([]);
        setCurrentLanguage('en');
        setTranslationStatus(null);
        setError(null);
        setIsTranslating(false);
    }, [cancelPolling]);

    return {
        isTranslating,
        translationStatus,
        translatedPages,
        currentLanguage,
        error,
        translateBook,
        getTranslatedPages,
        checkStatus,
        setCurrentLanguage,
        clearTranslation,
    };
}
