import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';

import { API_BASE_URL } from '../lib/config';
import { apiFetch } from '../lib/api';

interface AuthenticatedImageProps {
  src: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
}

function toApiPath(src: string): string | null {
  if (src.startsWith('/runtime/')) {
    return src;
  }

  if (src.startsWith(API_BASE_URL)) {
    const maybePath = src.slice(API_BASE_URL.length);
    if (maybePath.startsWith('/runtime/')) {
      return maybePath;
    }
  }

  return null;
}

export function AuthenticatedImage({ src, alt, className, style }: AuthenticatedImageProps) {
  const [resolvedSrc, setResolvedSrc] = useState<string>(src);

  const runtimePath = useMemo(() => toApiPath(src), [src]);

  useEffect(() => {
    let isCancelled = false;
    let objectUrl: string | null = null;

    async function loadProtectedImage() {
      if (!runtimePath) {
        setResolvedSrc(src);
        return;
      }

      try {
        const response = await apiFetch(runtimePath);
        if (!response.ok) {
          setResolvedSrc('');
          return;
        }
        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        if (!isCancelled) {
          setResolvedSrc(objectUrl);
        }
      } catch {
        if (!isCancelled) {
          setResolvedSrc('');
        }
      }
    }

    void loadProtectedImage();

    return () => {
      isCancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [runtimePath, src]);

  if (!resolvedSrc) {
    return (
      <div
        aria-label={alt}
        className={className}
        style={style}
      />
    );
  }

  return <img src={resolvedSrc} alt={alt} className={className} style={style} />;
}
