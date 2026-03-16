/**
 * useBooks - Hook for fetching user's book library
 */

import { useState, useEffect, useCallback } from 'react';
import { apiGet, apiDelete, ApiError } from '../lib/api';

export interface Book {
    id: string;
    title: string;
    author: string;
    page_count: number;
    created_at: string | null;
    has_cache: boolean;
    reader_ready?: boolean;
    lifecycle_status?: string;
    capabilities?: {
        read?: 'pending' | 'ready';
        chat?: 'pending' | 'ready';
        images?: 'pending' | 'partial' | 'ready' | 'error';
        audio?: 'pending' | 'starter_ready' | 'partial' | 'ready' | 'error';
    };
    status?: string;
    feature_state?: {
        reader_ready?: boolean;
        analysis_ready?: boolean;
        images_ready?: boolean;
        audio_starter_ready?: boolean;
        chat_ready?: boolean;
    };
}

export interface UseBooksReturn {
    books: Book[];
    isLoading: boolean;
    error: string | null;
    refetch: () => Promise<void>;
    deleteBook: (bookId: string) => Promise<void>;
}

export function useBooks(): UseBooksReturn {
    const [books, setBooks] = useState<Book[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const fetchBooks = useCallback(async () => {
        setIsLoading(true);
        setError(null);

        try {
            const data = await apiGet<{ books: Book[] }>('/api/books', {
                requireAuth: true,
            });
            setBooks(data.books || []);
        } catch (err: unknown) {
            // No token yet (bootstrapping) — show empty library, not an error.
            if (err instanceof ApiError && err.status === 401) {
                setBooks([]);
            } else {
                const errorMessage = err instanceof Error ? err.message : 'Failed to load books';
                setError(errorMessage);
                console.error('[useBooks] Error:', errorMessage);
            }
        } finally {
            setIsLoading(false);
        }
    }, []);

    const deleteBook = useCallback(async (bookId: string) => {
        // Capture the removed book before filtering so rollback only restores
        // that single item — avoids clobbering concurrent deletes.
        let removedBook: Book | undefined;
        setBooks(prev => {
            removedBook = prev.find(b => b.id === bookId);
            return prev.filter(b => b.id !== bookId);
        });

        try {
            await apiDelete(`/api/books/${bookId}`);
        } catch (err) {
            // Rollback only the specific book that was removed.
            if (removedBook) {
                const book = removedBook;
                setBooks(prev => {
                    // Guard against double-insertion if state changed.
                    if (prev.some(b => b.id === bookId)) return prev;
                    return [...prev, book];
                });
            }
            // Re-throw so callers (LibraryView) can surface the error to the user.
            throw err;
        }
    }, []);

    useEffect(() => {
        fetchBooks();
    }, [fetchBooks]);

    return {
        books,
        isLoading,
        error,
        refetch: fetchBooks,
        deleteBook,
    };
}
