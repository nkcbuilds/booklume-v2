/**
 * useBookUpload - Hook for uploading books to the backend
 */

import { useState, useCallback } from 'react';
import { apiPostForm, ApiError } from '../lib/api';

export interface UploadResult {
    book_id: string;
    title: string;
    author: string;
    page_count: number;
    status_url?: string;
    pages_url?: string;
}

export interface UseBookUploadReturn {
    isUploading: boolean;
    error: string | null;
    uploadBook: (file: File, title?: string) => Promise<UploadResult | null>;
}

export function useBookUpload(): UseBookUploadReturn {
    const [isUploading, setIsUploading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const uploadBook = useCallback(async (file: File, title?: string): Promise<UploadResult | null> => {
        if (!file.name.toLowerCase().endsWith('.pdf')) {
            setError('Please upload a PDF file');
            return null;
        }

        setIsUploading(true);
        setError(null);

        try {
            const formData = new FormData();
            formData.append('file', file);
            if (title) {
                formData.append('title', title);
            }

            const data = await apiPostForm<UploadResult>('/api/books/upload', formData);
            return data;
        } catch (err: unknown) {
            const message = err instanceof ApiError
                ? (err.detail || err.message)
                : err instanceof Error
                    ? err.message
                    : 'Upload failed';
            setError(message);
            return null;
        } finally {
            setIsUploading(false);
        }
    }, []);

    return {
        isUploading,
        error,
        uploadBook,
    };
}
