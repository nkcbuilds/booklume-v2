/**
 * useDebate - Smart chat hook backed by the canonical chat endpoint.
 */

import { useState, useCallback } from 'react';
import { getAuthToken } from '../lib/firebase';

const FASTAPI_URL = import.meta.env.VITE_FASTAPI_URL || 'http://localhost:8000';

export interface ReaderPositionPayload {
    page?: number;
    chapter_id?: string | null;
}

export interface DebateMessage {
    type: 'user' | 'ai';
    text: string;
    badge?: string;
    mode?: string;
}

export interface UseDebateReturn {
    messages: DebateMessage[];
    isLoading: boolean;
    error: string | null;
    streamingText: string;
    activeBadge: string | null;
    sendMessage: (bookId: string, question: string, readerPosition?: ReaderPositionPayload) => Promise<void>;
    clearMessages: () => void;
}

export function useDebate(): UseDebateReturn {
    const [messages, setMessages] = useState<DebateMessage[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [streamingText, setStreamingText] = useState('');
    const [activeBadge, setActiveBadge] = useState<string | null>(null);

    const sendMessage = useCallback(async (
        bookId: string,
        question: string,
        readerPosition?: ReaderPositionPayload
    ) => {
        if (!question.trim()) return;

        const userMessage: DebateMessage = { type: 'user', text: question };
        setMessages((prev) => [...prev, userMessage]);
        setIsLoading(true);
        setError(null);
        setStreamingText('');

        try {
            const token = await getAuthToken();
            if (!token) {
                throw new Error('Start a guest session or sign in to continue.');
            }

            const response = await fetch(`${FASTAPI_URL}/api/books/${bookId}/chat`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    message: question,
                    reader_position: readerPosition || undefined,
                }),
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.detail || 'Request failed');
            }

            const data = await response.json();
            setActiveBadge(data.badge || null);
            setMessages((prev) => [
                ...prev,
                {
                    type: 'ai',
                    text: data.answer,
                    badge: data.badge,
                    mode: data.mode,
                },
            ]);
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Request failed';
            setError(message);
            setMessages((prev) => prev.slice(0, -1));
        } finally {
            setIsLoading(false);
            setStreamingText('');
        }
    }, []);

    const clearMessages = useCallback(() => {
        setMessages([]);
        setError(null);
        setStreamingText('');
        setActiveBadge(null);
    }, []);

    return {
        messages,
        isLoading,
        error,
        streamingText,
        activeBadge,
        sendMessage,
        clearMessages,
    };
}
