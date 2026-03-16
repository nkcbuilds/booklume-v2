/**
 * Centralized client configuration for BookLume.
 *
 * Rules:
 * - In dev (`import.meta.env.DEV`): default to http://localhost:8000 when
 *   VITE_FASTAPI_URL is not set so local development works out-of-the-box.
 * - In non-dev builds: a missing VITE_FASTAPI_URL is a fatal misconfiguration
 *   and the app fails loudly at startup rather than silently calling localhost.
 */

function resolveApiUrl(): string {
    const raw = import.meta.env.VITE_FASTAPI_URL as string | undefined;
    const explicit = raw?.trim().replace(/\/+$/, '');
    if (explicit) return explicit;

    if (import.meta.env.DEV) {
        return 'http://localhost:8000';
    }

    throw new Error(
        '[BookLume] VITE_FASTAPI_URL is not set. ' +
        'Production builds must specify the backend URL via environment variables.'
    );
}

/** Absolute base URL of the FastAPI backend (no trailing slash). */
export const API_BASE_URL: string = resolveApiUrl();
