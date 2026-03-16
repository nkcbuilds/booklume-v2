/**
 * useDebate - Smart chat hook backed by the canonical chat endpoint.
 */

import { useState, useCallback } from 'react';
import { apiPost } from '../lib/api';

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

interface ChatResponse {
    answer: string;
    badge?: string;
    mode?: string;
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
            const data = await apiPost<ChatResponse>(
                `/api/books/${bookId}/chat`,
                {
                    message: question,
                    reader_position: readerPosition || undefined,
                },
            );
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
            setActiveBadge(null);
            // Remove the user message we optimistically added.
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
