/**
 * useTranslation - Hook for managing book translations
 */

import { useState, useCallback } from 'react';
import { getAuthToken } from '../lib/firebase';

const FASTAPI_URL = (import.meta as any).env?.VITE_FASTAPI_URL || 'http://localhost:8000';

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

    const translateBook = useCallback(async (bookId: string, targetLanguage: string) => {
        if (targetLanguage === 'en') {
            // Revert to original
            setTranslatedPages([]);
            setCurrentLanguage('en');
            setTranslationStatus(null);
            return;
        }

        setIsTranslating(true);
        setError(null);

        try {
            const token = await getAuthToken();
            if (!token) {
                throw new Error('Start a guest session or sign in to continue.');
            }

            // Start translation
            const response = await fetch(`${FASTAPI_URL}/api/books/${bookId}/translate`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ target_language: targetLanguage }),
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.detail || 'Translation failed');
            }

            const status: TranslationStatus = await response.json();
            setTranslationStatus(status);
            setCurrentLanguage(targetLanguage);

            // If already completed, fetch pages immediately
            if (status.status === 'completed') {
                const pages = await getTranslatedPages(bookId, targetLanguage);
                setTranslatedPages(pages);
                setIsTranslating(false);
            } else {
                // Poll for completion
                pollTranslationStatus(bookId, targetLanguage);
            }
        } catch (err: any) {
            setError(err.message);
            setIsTranslating(false);
        }
    }, []);

    const pollTranslationStatus = useCallback(async (bookId: string, language: string) => {
        let lastFetchedCount = 0;

        const poll = async () => {
            try {
                const status = await checkStatus(bookId, language);
                setTranslationStatus(status);

                // Fetch new pages if more have been translated
                if (status.translated_pages > lastFetchedCount) {
                    const pages = await getTranslatedPages(bookId, language);
                    setTranslatedPages(pages);
                    lastFetchedCount = status.translated_pages;
                }

                if (status.status === 'completed') {
                    // Final fetch to ensure we have all pages
                    const pages = await getTranslatedPages(bookId, language);
                    setTranslatedPages(pages);
                    setIsTranslating(false);
                } else if (status.status === 'error') {
                    setError('Translation failed');
                    setIsTranslating(false);
                } else {
                    // Continue polling (faster interval for progressive updates)
                    setTimeout(poll, 1500);
                }
            } catch (err) {
                console.error('Polling error:', err);
                setTimeout(poll, 3000);
            }
        };

        poll();
    }, []);

    const checkStatus = useCallback(async (bookId: string, language: string): Promise<TranslationStatus> => {
        const token = await getAuthToken();
        if (!token) {
            throw new Error('Start a guest session or sign in to continue.');
        }

        const response = await fetch(`${FASTAPI_URL}/api/books/${bookId}/translations/${language}/status`, {
            headers: {
                'Authorization': `Bearer ${token}`,
            },
        });

        if (!response.ok) {
            throw new Error('Failed to get translation status');
        }

        return response.json();
    }, []);

    const getTranslatedPages = useCallback(async (bookId: string, language: string): Promise<TranslatedPage[]> => {
        const token = await getAuthToken();
        if (!token) {
            throw new Error('Start a guest session or sign in to continue.');
        }

        const response = await fetch(`${FASTAPI_URL}/api/books/${bookId}/translations/${language}/pages`, {
            headers: {
                'Authorization': `Bearer ${token}`,
            },
        });

        if (!response.ok) {
            if (response.status === 404) {
                return [];
            }
            throw new Error('Failed to get translated pages');
        }

        const data = await response.json();
        return data.pages || [];
    }, []);

    const clearTranslation = useCallback(() => {
        setTranslatedPages([]);
        setCurrentLanguage('en');
        setTranslationStatus(null);
        setError(null);
        setIsTranslating(false);
    }, []);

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
