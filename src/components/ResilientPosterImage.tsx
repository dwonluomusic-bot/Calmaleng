import { ReactNode, useEffect, useMemo, useState } from 'react';
import {
  getPosterProxyUrl,
  isExternalHttpUrl,
  normalizeGoogleDrivePosterUrl,
} from '../services/firestoreService';

type LoadStage = 'direct' | 'proxy' | 'cache-bust' | 'failed';

interface ResilientPosterImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
  ariaHidden?: boolean;
  fallback?: ReactNode;
  onResolvedLoad?: (activeSrc: string) => void;
  onAllFailed?: () => void;
}

export function ResilientPosterImage({
  src,
  alt,
  className = '',
  loading,
  ariaHidden,
  fallback = null,
  onResolvedLoad,
  onAllFailed,
}: ResilientPosterImageProps) {
  const trimmedSrc = normalizeGoogleDrivePosterUrl(src);
  const [stageState, setStageState] = useState<{
    src: string;
    stage: LoadStage;
    cacheBustNonce: number;
  }>({
    src: trimmedSrc,
    stage: 'direct',
    cacheBustNonce: 0,
  });

  useEffect(() => {
    setStageState({
      src: trimmedSrc,
      stage: 'direct',
      cacheBustNonce: 0,
    });
  }, [trimmedSrc]);

  const currentStage: LoadStage =
    stageState.src === trimmedSrc ? stageState.stage : 'direct';

  const activeSrc = useMemo(() => {
    if (!trimmedSrc || currentStage === 'failed') return '';
    if (currentStage === 'proxy') {
      return getPosterProxyUrl(trimmedSrc);
    }
    if (currentStage === 'cache-bust') {
      const sep = trimmedSrc.includes('?') ? '&' : '?';
      return `${trimmedSrc}${sep}v=${stageState.cacheBustNonce}`;
    }
    return trimmedSrc;
  }, [trimmedSrc, currentStage, stageState.cacheBustNonce]);

  if (!trimmedSrc || currentStage === 'failed' || !activeSrc) {
    return <>{fallback}</>;
  }

  return (
    <img
      key={activeSrc}
      src={activeSrc}
      alt={alt}
      loading={loading}
      aria-hidden={ariaHidden}
      referrerPolicy="no-referrer"
      onLoad={() => {
        onResolvedLoad?.(activeSrc);
      }}
      onError={() => {
        if (currentStage === 'direct') {
          if (isExternalHttpUrl(trimmedSrc)) {
            setStageState({ src: trimmedSrc, stage: 'proxy', cacheBustNonce: 0 });
            return;
          }
          if (
            trimmedSrc.startsWith('/uploads/') ||
            trimmedSrc.startsWith('/api/media/r2/')
          ) {
            setStageState({
              src: trimmedSrc,
              stage: 'cache-bust',
              cacheBustNonce: Date.now(),
            });
            return;
          }
        }
        setStageState({ src: trimmedSrc, stage: 'failed', cacheBustNonce: 0 });
        onAllFailed?.();
      }}
      className={className}
    />
  );
}
