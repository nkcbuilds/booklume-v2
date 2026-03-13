/**
 * useBookUpload - Hook for uploading books to the backend
 */

import { useState, useCallback } from 'react';
import { getAuthToken } from '../lib/firebase';

const FASTAPI_URL = import.meta.env.VITE_FASTAPI_URL || 'http://localhost:8000';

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
    uploadBook: (file: File) => Promise<UploadResult | null>;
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
            const token = await getAuthToken();
            if (!token) {
                throw new Error('Start a guest session or sign in to upload books.');
            }

            const formData = new FormData();
            formData.append('file', file);
            if (title) {
                formData.append('title', title);
            }

            const response = await fetch(`${FASTAPI_URL}/api/books/upload`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${token}`,
                },
                body: formData,
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.detail || `Upload failed: ${response.statusText}`);
            }

            const data: UploadResult = await response.json();
            return data;
        } catch (err: any) {
            setError(err.message);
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
