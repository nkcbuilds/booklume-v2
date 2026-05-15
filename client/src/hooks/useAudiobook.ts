import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiGet, apiPost, ApiError, apiFetch } from '../lib/api';
import { API_BASE_URL } from '../lib/config';

export interface AudioPart {
    part_id: string;
    page_number: number;
    speaker_id: string;
    speaker_label: string;
    speaker_confidence: number;
    voice_name: string;
    voice_role?: string;
    text: string;
    status: string;
    audio_url?: string | null;
    audio_engine?: string;
    audio_version?: string;
    language?: string;
}

export interface AudioSegment {
    segment_id: string;
    chapter_id: string;
    page_start: number;
    page_end: number;
    is_starter: boolean;
    status: string;
    script_preview: string;
    parts: AudioPart[];
    audio_engine?: string;
    audio_version?: string;
    language?: string;
}

export interface UseAudiobookReturn {
    manifest: AudioSegment[];
    isLoading: boolean;
    isPlaying: boolean;
    isPaused: boolean;
    progressRatio: number;
    currentPart: AudioPart | null;
    playbackSpeed: number;
    setPlaybackSpeed: (speed: number) => void;
    loadManifest: (bookId: string) => Promise<AudioSegment[]>;
    startPlayback: (bookId: string, fromPage?: number) => Promise<void>;
    togglePlayback: () => void;
    stopPlayback: () => void;
    requestMoreAudio: (bookId: string) => Promise<void>;
}

function normalizeUrl(url?: string | null): string | null {
    if (!url) return null;
    if (url.startsWith('http://') || url.startsWith('https://')) {
        return url;
    }
    return `${API_BASE_URL}${url}`;
}

export function useAudiobook(): UseAudiobookReturn {
    const [manifest, setManifest] = useState<AudioSegment[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isPaused, setIsPaused] = useState(false);
    const [currentPart, setCurrentPart] = useState<AudioPart | null>(null);
    const [playbackSpeed, setPlaybackSpeed] = useState(1);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const queueRef = useRef<AudioPart[]>([]);
    const activeBookIdRef = useRef<string | null>(null);
    const currentAudioObjectUrlRef = useRef<string | null>(null);
    const abortControllerRef = useRef<AbortController | null>(null);
    const totalReadyParts = useMemo(
        () => manifest.flatMap((segment) => segment.parts).filter((part) => part.status === 'ready').length,
        [manifest]
    );
    const playedReadyParts = useMemo(() => {
        if (!currentPart) return 0;
        const all = manifest.flatMap((segment) => segment.parts).filter((part) => part.status === 'ready');
        const index = all.findIndex((part) => part.part_id === currentPart.part_id);
        return index >= 0 ? index + 1 : 0;
    }, [manifest, currentPart]);

    const clearCurrentAudioObjectUrl = useCallback(() => {
        if (currentAudioObjectUrlRef.current) {
            URL.revokeObjectURL(currentAudioObjectUrlRef.current);
            currentAudioObjectUrlRef.current = null;
        }
    }, []);

    const resolveAudioSource = useCallback(async (url?: string | null): Promise<string | null> => {
        if (abortControllerRef.current) {
            abortControllerRef.current.abort();
        }
        const controller = new AbortController();
        abortControllerRef.current = controller;

        const normalized = normalizeUrl(url);
        if (!normalized) return null;

        if (!normalized.includes('/runtime/')) {
            return normalized;
        }

        let runtimePath: string;
        if (normalized.startsWith(API_BASE_URL)) {
            runtimePath = normalized.slice(API_BASE_URL.length);
        } else {
            try {
                const parsed = new URL(normalized);
                runtimePath = parsed.pathname;
            } catch {
                runtimePath = normalized;
            }
        }

        try {
            const response = await apiFetch(runtimePath, { signal: controller.signal });
            if (!response.ok) {
                return null;
            }
            const blob = await response.blob();
            clearCurrentAudioObjectUrl();
            const objectUrl = URL.createObjectURL(blob);
            currentAudioObjectUrlRef.current = objectUrl;
            return objectUrl;
        } catch (err) {
            if (err instanceof Error && err.name === 'AbortError') {
                return null;
            }
            throw err;
        }
    }, [clearCurrentAudioObjectUrl]);

    const loadManifest = useCallback(async (bookId: string): Promise<AudioSegment[]> => {
        setIsLoading(true);
        try {
            const data = await apiGet<{ segments: AudioSegment[] }>(
                `/api/books/${bookId}/audio/manifest`,
            );
            const segments = data.segments || [];
            setManifest(segments);
            return segments;
        } catch (err) {
            if (err instanceof ApiError && err.status === 401) {
                // Not authenticated yet — return empty.
                return [];
            }
            throw err;
        } finally {
            setIsLoading(false);
        }
    }, []);

    const requestMoreAudio = useCallback(async (bookId: string) => {
        try {
            await apiPost(`/api/books/${bookId}/audio/generate`);
        } catch (err) {
            // Best-effort; don't block playback on generation failures.
            console.debug('[useAudiobook] requestMoreAudio failed:', err);
        }
    }, []);

    const playNext = useCallback(async () => {
        const next = queueRef.current.shift() || null;
        if (!next) {
            if (activeBookIdRef.current) {
                const segments = await loadManifest(activeBookIdRef.current);
                const readyParts = segments
                    .flatMap((segment) => segment.parts)
                    .filter((part) => part.status === 'ready' && (!currentPart || part.page_number > currentPart.page_number));
                if (readyParts.length > 0) {
                    queueRef.current = readyParts.slice(1);
                    const first = readyParts[0];
                    const src = await resolveAudioSource(first.audio_url);
                    if (src && audioRef.current) {
                        audioRef.current.src = src;
                        audioRef.current.playbackRate = playbackSpeed;
                        setCurrentPart(first);
                        setIsPlaying(true);
                        setIsPaused(false);
                        void audioRef.current.play().catch(() => {
                            setIsPlaying(false);
                            setIsPaused(false);
                        });
                        return;
                    }
                }
            }
            setCurrentPart(null);
            setIsPlaying(false);
            setIsPaused(false);
            return;
        }
        const src = await resolveAudioSource(next.audio_url);
        if (!src || !audioRef.current) {
            void playNext();
            return;
        }

        audioRef.current.src = src;
        audioRef.current.playbackRate = playbackSpeed;
        setCurrentPart(next);
        setIsPlaying(true);
        setIsPaused(false);
        void audioRef.current.play().catch(() => {
            setIsPlaying(false);
            setIsPaused(false);
        });
    }, [currentPart, loadManifest, playbackSpeed, resolveAudioSource]);

    const startPlayback = useCallback(async (bookId: string, fromPage = 1) => {
        const segments = await loadManifest(bookId);
        activeBookIdRef.current = bookId;
        await requestMoreAudio(bookId);
        const readyParts = segments
            .flatMap((segment) => segment.parts)
            .filter((part) => part.status === 'ready' && part.page_number >= fromPage);
        if (readyParts.length === 0) {
            return;
        }
        queueRef.current = readyParts.slice(1);
        if (!audioRef.current) {
            audioRef.current = new Audio();
        }
        audioRef.current.onended = () => { void playNext(); };
        audioRef.current.onerror = () => { void playNext(); };
        const first = readyParts[0];
        const src = await resolveAudioSource(first.audio_url);
        if (!src) return;
        audioRef.current.src = src;
        audioRef.current.playbackRate = playbackSpeed;
        setCurrentPart(first);
        setIsPlaying(true);
        setIsPaused(false);
        await audioRef.current.play().catch(() => {
            setIsPlaying(false);
        });
    }, [loadManifest, playbackSpeed, playNext, requestMoreAudio, resolveAudioSource]);

    const togglePlayback = useCallback(() => {
        if (!audioRef.current) return;
        if (isPlaying && !isPaused) {
            audioRef.current.pause();
            setIsPaused(true);
            return;
        }
        audioRef.current.playbackRate = playbackSpeed;
        void audioRef.current.play();
        setIsPlaying(true);
        setIsPaused(false);
    }, [isPaused, isPlaying, playbackSpeed]);

    const stopPlayback = useCallback(() => {
        if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.currentTime = 0;
            audioRef.current.src = '';
        }
        clearCurrentAudioObjectUrl();
        activeBookIdRef.current = null;
        queueRef.current = [];
        setCurrentPart(null);
        setIsPlaying(false);
        setIsPaused(false);
    }, [clearCurrentAudioObjectUrl]);

    useEffect(() => {
        if (audioRef.current) {
            audioRef.current.playbackRate = playbackSpeed;
        }
    }, [playbackSpeed]);

    useEffect(() => {
        return () => {
            if (audioRef.current) {
                audioRef.current.pause();
                audioRef.current.src = '';
            }
            clearCurrentAudioObjectUrl();
        };
    }, [clearCurrentAudioObjectUrl]);

    return {
        manifest,
        isLoading,
        isPlaying,
        isPaused,
        progressRatio: totalReadyParts > 0 ? playedReadyParts / totalReadyParts : 0,
        currentPart,
        playbackSpeed,
        setPlaybackSpeed,
        loadManifest,
        startPlayback,
        togglePlayback,
        stopPlayback,
        requestMoreAudio,
    };
}
