/**
 * useDefinition - Selection explanation for canonical reader artifacts.
 */

import { useState, useCallback } from 'react';
import { getAuthToken } from '../lib/firebase';

const FASTAPI_URL = (import.meta as unknown as { env: Record<string, string> }).env.VITE_FASTAPI_URL || 'http://localhost:8000';

export interface DefinitionResult {
    word: string;
    definition: string;
}

export interface ContextResult {
    word: string;
    context_usage: string;
}

export interface ReaderPositionPayload {
    page?: number;
    chapter_id?: string | null;
}

export interface UseDefinitionReturn {
    isDefinitionLoading: boolean;
    definitionError: string | null;
    definition: DefinitionResult | null;
    isContextLoading: boolean;
    contextError: string | null;
    contextUsage: ContextResult | null;
    getDefinition: (
        bookId: string,
        selectionText: string,
        nearbyText: string,
        readerPosition?: ReaderPositionPayload
    ) => Promise<void>;
    getContextUsage: (
        bookId: string,
        selectionText: string,
        nearbyText: string,
        readerPosition?: ReaderPositionPayload
    ) => Promise<void>;
    clearResult: () => void;
}

export function useDefinition(): UseDefinitionReturn {
    const [isDefinitionLoading, setIsDefinitionLoading] = useState(false);
    const [definitionError, setDefinitionError] = useState<string | null>(null);
    const [definition, setDefinition] = useState<DefinitionResult | null>(null);
    const [isContextLoading, setIsContextLoading] = useState(false);
    const [contextError, setContextError] = useState<string | null>(null);
    const [contextUsage, setContextUsage] = useState<ContextResult | null>(null);

    const fetchExplain = useCallback(async (
        bookId: string,
        selectionText: string,
        nearbyText: string,
        readerPosition?: ReaderPositionPayload
    ) => {
        const token = await getAuthToken();
        if (!token) {
            throw new Error('Start a guest session or sign in to continue.');
        }

        const response = await fetch(`${FASTAPI_URL}/api/books/${bookId}/selection/explain`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                selection_text: selectionText,
                nearby_text: nearbyText,
                reader_position: readerPosition || undefined,
            }),
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(errorData.detail || 'Failed to explain selection');
        }

        return response.json();
    }, []);

    const getDefinition = useCallback(async (
        bookId: string,
        selectionText: string,
        nearbyText: string,
        readerPosition?: ReaderPositionPayload
    ) => {
        setIsDefinitionLoading(true);
        setDefinitionError(null);

        try {
            const data = await fetchExplain(bookId, selectionText, nearbyText, readerPosition);
            setDefinition({
                word: selectionText,
                definition: data.definition,
            });
            setContextUsage({
                word: selectionText,
                context_usage: data.story_context,
            });
            setContextError(null);
        } catch (err: unknown) {
            setDefinitionError(err instanceof Error ? err.message : 'Failed to fetch definition');
        } finally {
            setIsDefinitionLoading(false);
        }
    }, [fetchExplain]);

    const getContextUsage = useCallback(async (
        bookId: string,
        selectionText: string,
        nearbyText: string,
        readerPosition?: ReaderPositionPayload
    ) => {
        setIsContextLoading(true);
        setContextError(null);

        try {
            const data = await fetchExplain(bookId, selectionText, nearbyText, readerPosition);
            setDefinition({
                word: selectionText,
                definition: data.definition,
            });
            setContextUsage({
                word: selectionText,
                context_usage: data.story_context,
            });
            setDefinitionError(null);
        } catch (err: unknown) {
            setContextError(err instanceof Error ? err.message : 'Failed to fetch context');
        } finally {
            setIsContextLoading(false);
        }
    }, [fetchExplain]);

    const clearResult = useCallback(() => {
        setDefinition(null);
        setDefinitionError(null);
        setContextUsage(null);
        setContextError(null);
    }, []);

    return {
        isDefinitionLoading,
        definitionError,
        definition,
        isContextLoading,
        contextError,
        contextUsage,
        getDefinition,
        getContextUsage,
        clearResult,
    };
}
