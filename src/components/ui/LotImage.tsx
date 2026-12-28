'use client';

/* eslint-disable @next/next/no-img-element */
// Custom <picture> serves low-weight -sm.webp variants when Addis 3G Data-Saver is enabled
// and keeps CLS at 0 via explicit intrinsic width/height dimensions.

import { useDataSaver } from '@/components/layout/DataSaverProvider';

const IMAGE_DIMENSIONS: Record<
  string,
  { width: number; height: number; smW: number; fullW: number }
> = {
  'hero-yirgacheffe': { width: 1280, height: 720, smW: 800, fullW: 1280 },
  'lot-gedeb-washed': { width: 768, height: 960, smW: 512, fullW: 768 },
  'lot-sidama-canopy': { width: 960, height: 640, smW: 520, fullW: 960 },
  'lot-guji-cupping': { width: 960, height: 640, smW: 520, fullW: 960 },
};

interface LotImageProps {
  stem: string;
  alt: string;
  className?: string;
  priority?: boolean;
  sizes?: string;
}

export function LotImage({
  stem,
  alt,
  className = '',
  priority = false,
  sizes,
}: LotImageProps) {
  const { dataSaver } = useDataSaver();
  const dims = IMAGE_DIMENSIONS[stem] ?? { width: 960, height: 640, smW: 520, fullW: 960 };

  const webpSm = `/images/${stem}-sm.webp`;
  const webpFull = `/images/${stem}.webp`;
  const jpgFallback = `/images/${stem}.jpg`;

  if (dataSaver) {
    return (
      <img
        src={webpSm}
        alt={alt}
        width={dims.width}
        height={dims.height}
        loading={priority ? 'eager' : 'lazy'}
        decoding={priority ? 'sync' : 'async'}
        fetchPriority={priority ? 'high' : 'low'}
        className={`rounded-none bg-surface object-cover ${className}`}
      />
    );
  }

  return (
    <picture className="block h-full w-full">
      <source
        type="image/webp"
        srcSet={`${webpSm} ${dims.smW}w, ${webpFull} ${dims.fullW}w`}
        sizes={sizes ?? '(max-width: 768px) 100vw, 50vw'}
      />
      <img
        src={jpgFallback}
        alt={alt}
        width={dims.width}
        height={dims.height}
        loading={priority ? 'eager' : 'lazy'}
        decoding={priority ? 'sync' : 'async'}
        fetchPriority={priority ? 'high' : 'auto'}
        className={`rounded-none bg-surface object-cover ${className}`}
      />
    </picture>
  );
}
