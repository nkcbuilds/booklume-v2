/**
 * Shared API layer for BookLume.
 *
 * This module is the single place that decides when to attach bearer tokens,
 * refresh tokens, parse JSON, and normalize errors. Every hook should call
 * these helpers instead of using `fetch` + `getAuthToken` directly.
 *
 * Guest (anonymous) users are first-class: when no token is available
 * the helpers return a clear error rather than silently failing.
 */

import { API_BASE_URL } from './config';
import { getAuthToken } from './firebase';

// ---------------------------------------------------------------------------
// Error types
// ---------------------------------------------------------------------------

/** Normalized error thrown by all API helpers. */
export class ApiError extends Error {
    /** HTTP status code (0 for network errors). */
    readonly status: number;
    /** Parsed `detail` from the backend JSON body, if any. */
    readonly detail: string | undefined;

    constructor(message: string, status: number, detail?: string) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.detail = detail;
    }
}

// ---------------------------------------------------------------------------
// Auth header
// ---------------------------------------------------------------------------

/**
 * Get a fresh Authorization header map.
 *
 * Returns an empty object when the user has no token (pre-auth bootstrap).
 * Callers that *require* auth should check for a missing token and throw.
 */
async function authHeaders(): Promise<Record<string, string>> {
    const token = await getAuthToken();
    if (!token) return {};
    return { Authorization: `Bearer ${token}` };
}

/**
 * Same as `authHeaders`, but throws an `ApiError` when no token is available.
 * Use this for endpoints that always require authentication.
 */
async function requireAuthHeaders(): Promise<Record<string, string>> {
    const token = await getAuthToken();
    if (!token) {
        throw new ApiError(
            'Start a guest session or sign in to continue.',
            401,
        );
    }
    return { Authorization: `Bearer ${token}` };
}

// ---------------------------------------------------------------------------
// Response handling
// ---------------------------------------------------------------------------

async function handleResponse<T>(response: Response): Promise<T> {
    if (response.ok) {
        return response.json() as Promise<T>;
    }

    // Try to extract a structured error detail from the backend.
    let detail: string | undefined;
    try {
        const body = await response.json();
        detail = body?.detail ?? body?.message;
    } catch {
        // Body is not JSON or empty – fall through.
    }

    throw new ApiError(
        detail || `Request failed: ${response.statusText}`,
        response.status,
        detail,
    );
}

// ---------------------------------------------------------------------------
// Public helpers
// ---------------------------------------------------------------------------

export interface ApiGetOptions {
    /** If true (default), throw when no auth token is available. */
    requireAuth?: boolean;
}

/**
 * Authenticated GET request to the FastAPI backend.
 *
 * Gets a **fresh** token on every call so long-running polling sessions
 * never use a stale token.
 */
export async function apiGet<T = unknown>(
    path: string,
    options: ApiGetOptions = {},
): Promise<T> {
    const { requireAuth = true } = options;
    const headers = requireAuth
        ? await requireAuthHeaders()
        : await authHeaders();

    const response = await fetch(`${API_BASE_URL}${path}`, { headers });
    return handleResponse<T>(response);
}

/**
 * Authenticated JSON POST request.
 */
export async function apiPost<T = unknown>(
    path: string,
    body?: unknown,
): Promise<T> {
    const auth = await requireAuthHeaders();
    const response = await fetch(`${API_BASE_URL}${path}`, {
        method: 'POST',
        headers: {
            ...auth,
            'Content-Type': 'application/json',
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return handleResponse<T>(response);
}

/**
 * Authenticated multipart POST (for file uploads).
 *
 * Do **not** set Content-Type — the browser must set the boundary.
 */
export async function apiPostForm<T = unknown>(
    path: string,
    formData: FormData,
): Promise<T> {
    const auth = await requireAuthHeaders();
    const response = await fetch(`${API_BASE_URL}${path}`, {
        method: 'POST',
        headers: auth,
        body: formData,
    });
    return handleResponse<T>(response);
}

/**
 * Authenticated DELETE request.
 */
export async function apiDelete<T = unknown>(path: string): Promise<T> {
    const auth = await requireAuthHeaders();
    const response = await fetch(`${API_BASE_URL}${path}`, {
        method: 'DELETE',
        headers: auth,
    });
    return handleResponse<T>(response);
}

/**
 * Low-level authenticated fetch — returns the raw `Response` for cases that
 * need streaming or non-JSON handling. Gets a fresh token per call.
 */
export async function apiFetch(
    path: string,
    init?: RequestInit,
): Promise<Response> {
    const auth = await requireAuthHeaders();
    return fetch(`${API_BASE_URL}${path}`, {
        ...init,
        headers: {
            ...auth,
            ...(init?.headers ?? {}),
        },
    });
}
