/**
 * useBooks - Hook for fetching user's book library
 */

import { useState, useEffect, useCallback } from 'react';
import { getAuthToken } from '../lib/firebase';

const FASTAPI_URL = (import.meta as unknown as { env: Record<string, string> }).env.VITE_FASTAPI_URL || 'http://localhost:8000';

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
            const token = await getAuthToken();
            if (!token) {
                setBooks([]);
                setIsLoading(false);
                return;
            }

            const response = await fetch(`${FASTAPI_URL}/api/books`, {
                method: 'GET',
                headers: {
                    'Authorization': `Bearer ${token}`,
                },
            });

            if (!response.ok) {
                throw new Error(`Failed to fetch books: ${response.statusText}`);
            }

            const data = await response.json();
            setBooks(data.books || []);
        } catch (err: unknown) {
            const errorMessage = err instanceof Error ? err.message : 'Failed to load books';
            setError(errorMessage);
            console.error('[useBooks] Error:', errorMessage);
        } finally {
            setIsLoading(false);
        }
    }, []);

    const deleteBook = useCallback(async (bookId: string) => {
        try {
            const token = await getAuthToken();
            if (!token) return;

            const response = await fetch(`${FASTAPI_URL}/api/books/${bookId}`, {
                method: 'DELETE',
                headers: {
                    'Authorization': `Bearer ${token}`,
                },
            });

            if (!response.ok) {
                throw new Error('Failed to delete book');
            }

            // Optimistically update UI
            setBooks(prev => prev.filter(b => b.id !== bookId));
        } catch (err) {
            console.error('Error deleting book:', err);
            // Re-fetch to ensure sync
            fetchBooks();
        }
    }, [fetchBooks]);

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
