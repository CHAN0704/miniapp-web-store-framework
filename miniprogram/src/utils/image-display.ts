export type ImageDisplayMode = 'cover' | 'contain';
export interface ImageDisplayMeta {
  displayMode?: ImageDisplayMode;
  focalX?: number;
  focalY?: number;
  zoom?: number;
}

export const DEFAULT_IMAGE_DISPLAY: Required<ImageDisplayMeta> = {
  displayMode: 'cover', focalX: 0.5, focalY: 0.5, zoom: 1,
};

export function resolveDisplay(meta?: ImageDisplayMeta | null): Required<ImageDisplayMeta> {
  const m = meta || {};
  const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(n) ? n : a));
  return {
    displayMode: m.displayMode === 'contain' ? 'contain' : 'cover',
    focalX: clamp(Number(m.focalX ?? 0.5), 0, 1),
    focalY: clamp(Number(m.focalY ?? 0.5), 0, 1),
    zoom: clamp(Number(m.zoom ?? 1), 1, 3),
  };
}

/** Inline styles for a View that uses background-image (H5 + weapp). */
export function coverBackgroundStyle(url: string, meta?: ImageDisplayMeta | null): Record<string, string> {
  const d = resolveDisplay(meta);
  const fx = `${Math.round(d.focalX * 1000) / 10}%`;
  const fy = `${Math.round(d.focalY * 1000) / 10}%`;
  const safe = url.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  if (d.displayMode === 'contain') {
    return {
      backgroundColor: 'transparent',
      backgroundImage: `url("${safe}")`,
      backgroundSize: 'contain',
      backgroundPosition: 'center center',
      backgroundRepeat: 'no-repeat',
    };
  }
  return {
    backgroundImage: `url("${safe}")`,
    backgroundSize: 'cover',
    backgroundPosition: `${fx} ${fy}`,
    backgroundRepeat: 'no-repeat',
    transform: `scale(${d.zoom})`,
    transformOrigin: `${fx} ${fy}`,
  };
}

export function galleryItemUrl(item: string | { url?: string } | null | undefined): string {
  if (!item) return '';
  if (typeof item === 'string') return item;
  return String(item.url || '');
}

export function galleryItemDisplay(item: string | (ImageDisplayMeta & { url?: string }) | null | undefined): ImageDisplayMeta {
  if (!item || typeof item === 'string') return { ...DEFAULT_IMAGE_DISPLAY };
  return resolveDisplay(item);
}
