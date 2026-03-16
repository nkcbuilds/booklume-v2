import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

/**
 * Tests for client/src/lib/config.ts
 *
 * The module reads VITE_FASTAPI_URL at import time, so we test it
 * by dynamically importing after manipulating import.meta.env.
 */

describe('config – resolveApiUrl', () => {
    const originalEnv = { ...import.meta.env };

    beforeEach(() => {
        vi.resetModules();
    });

    afterEach(() => {
        // Restore the original env after each test.
        Object.keys(import.meta.env).forEach((key) => {
            if (!(key in originalEnv)) {
                delete (import.meta.env as any)[key];
            }
        });
        Object.assign(import.meta.env, originalEnv);
        vi.resetModules();
    });

    it('returns the explicit VITE_FASTAPI_URL when set', async () => {
        (import.meta.env as any).VITE_FASTAPI_URL = 'https://api.example.com';
        const { API_BASE_URL } = await import('./config');
        expect(API_BASE_URL).toBe('https://api.example.com');
    });

    it('defaults to localhost:8000 in dev mode when VITE_FASTAPI_URL is missing', async () => {
        delete (import.meta.env as any).VITE_FASTAPI_URL;
        (import.meta.env as any).DEV = true;
        const { API_BASE_URL } = await import('./config');
        expect(API_BASE_URL).toBe('http://localhost:8000');
    });

    it('throws in non-dev mode when VITE_FASTAPI_URL is missing', async () => {
        delete (import.meta.env as any).VITE_FASTAPI_URL;
        (import.meta.env as any).DEV = false;
        await expect(() => import('./config')).rejects.toThrow(
            /VITE_FASTAPI_URL is not set/,
        );
    });
});
