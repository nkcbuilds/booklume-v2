import { describe, expect, it, vi, beforeEach } from 'vitest';
import { ApiError, apiGet, apiPost, apiDelete, apiPostForm } from './api';

// ---------------------------------------------------------------------------
// Mock dependencies
// ---------------------------------------------------------------------------

vi.mock('./config', () => ({
    API_BASE_URL: 'http://test-api:9000',
}));

const mockGetAuthToken = vi.fn();
vi.mock('./firebase', () => ({
    getAuthToken: (...args: any[]) => mockGetAuthToken(...args),
}));

// Capture fetch calls
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

beforeEach(() => {
    vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('apiGet', () => {
    it('sends a GET with a fresh bearer token', async () => {
        mockGetAuthToken.mockResolvedValue('tok-123');
        mockFetch.mockResolvedValue({
            ok: true,
            json: async () => ({ data: 42 }),
        });

        const result = await apiGet('/api/books');

        expect(mockFetch).toHaveBeenCalledWith('http://test-api:9000/api/books', {
            headers: { Authorization: 'Bearer tok-123' },
        });
        expect(result).toEqual({ data: 42 });
    });

    it('throws ApiError(401) when no token is available and requireAuth=true', async () => {
        mockGetAuthToken.mockResolvedValue(null);

        await expect(apiGet('/api/books')).rejects.toThrow(ApiError);
        try {
            await apiGet('/api/books');
        } catch (err) {
            expect((err as ApiError).status).toBe(401);
        }
    });

    it('sends a request without Authorization when requireAuth=false and no token', async () => {
        mockGetAuthToken.mockResolvedValue(null);
        mockFetch.mockResolvedValue({
            ok: true,
            json: async () => ({ public: true }),
        });

        const result = await apiGet('/health', { requireAuth: false });

        expect(mockFetch).toHaveBeenCalledWith('http://test-api:9000/health', {
            headers: {},
        });
        expect(result).toEqual({ public: true });
    });

    it('parses a backend error detail into ApiError', async () => {
        mockGetAuthToken.mockResolvedValue('tok');
        mockFetch.mockResolvedValue({
            ok: false,
            status: 422,
            statusText: 'Unprocessable Entity',
            json: async () => ({ detail: 'Bad page number' }),
        });

        try {
            await apiGet('/api/books/123/pages');
            expect.unreachable('should have thrown');
        } catch (err) {
            expect(err).toBeInstanceOf(ApiError);
            expect((err as ApiError).status).toBe(422);
            expect((err as ApiError).detail).toBe('Bad page number');
            expect((err as ApiError).message).toBe('Bad page number');
        }
    });
});

describe('apiPost', () => {
    it('sends a JSON POST with auth + Content-Type', async () => {
        mockGetAuthToken.mockResolvedValue('tok');
        mockFetch.mockResolvedValue({
            ok: true,
            json: async () => ({ id: 'abc' }),
        });

        await apiPost('/api/books/abc/chat', { message: 'hello' });

        const [url, init] = mockFetch.mock.calls[0];
        expect(url).toBe('http://test-api:9000/api/books/abc/chat');
        expect(init.method).toBe('POST');
        expect(init.headers).toEqual({
            Authorization: 'Bearer tok',
            'Content-Type': 'application/json',
        });
        expect(JSON.parse(init.body)).toEqual({ message: 'hello' });
    });
});

describe('apiDelete', () => {
    it('sends a DELETE with auth', async () => {
        mockGetAuthToken.mockResolvedValue('tok');
        mockFetch.mockResolvedValue({
            ok: true,
            json: async () => ({ deleted: true }),
        });

        await apiDelete('/api/books/xyz');

        const [url, init] = mockFetch.mock.calls[0];
        expect(url).toBe('http://test-api:9000/api/books/xyz');
        expect(init.method).toBe('DELETE');
        expect(init.headers.Authorization).toBe('Bearer tok');
    });
});

describe('apiPostForm', () => {
    it('sends multipart form data without overriding Content-Type', async () => {
        mockGetAuthToken.mockResolvedValue('tok');
        mockFetch.mockResolvedValue({
            ok: true,
            json: async () => ({ book_id: '1' }),
        });

        const fd = new FormData();
        fd.append('file', new Blob(['pdf-data']), 'test.pdf');

        await apiPostForm('/api/books/upload', fd);

        const [url, init] = mockFetch.mock.calls[0];
        expect(url).toBe('http://test-api:9000/api/books/upload');
        expect(init.method).toBe('POST');
        // Should NOT include Content-Type so the browser sets the boundary.
        expect(init.headers).toEqual({ Authorization: 'Bearer tok' });
        expect(init.body).toBe(fd);
    });
});
