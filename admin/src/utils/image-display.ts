export type ImageDisplayMode = 'cover' | 'contain';
export interface ImageDisplay {
  url: string;
  displayMode: ImageDisplayMode;
  focalX: number;
  focalY: number;
  zoom: number;
}
export type ImageDisplayMeta = Omit<ImageDisplay, 'url'>;
export const DEFAULT_IMAGE_DISPLAY: ImageDisplayMeta = { displayMode: 'cover', focalX: 0.5, focalY: 0.5, zoom: 1 };

function clamp(n: number, min: number, max: number) {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function normalizeImageDisplay(raw: unknown): ImageDisplay | null {
  if (typeof raw === 'string') {
    const url = raw.trim();
    return url ? { url, ...DEFAULT_IMAGE_DISPLAY } : null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const url = String(item.url || '').trim();
  if (!url) return null;
  return {
    url,
    displayMode: item.displayMode === 'contain' ? 'contain' : 'cover',
    focalX: clamp(Number(item.focalX ?? 0.5), 0, 1),
    focalY: clamp(Number(item.focalY ?? 0.5), 0, 1),
    zoom: clamp(Number(item.zoom ?? 1), 1, 3),
  };
}

export function normalizeGallery(raw: unknown, cover?: string): ImageDisplay[] {
  const list = Array.isArray(raw) ? raw.map(normalizeImageDisplay).filter(Boolean) as ImageDisplay[] : [];
  if (cover && !list.some(i => i.url === cover)) list.unshift({ url: cover, ...DEFAULT_IMAGE_DISPLAY });
  const seen = new Set<string>();
  return list.filter(i => (seen.has(i.url) ? false : (seen.add(i.url), true))).slice(0, 9);
}

export function frameStyle(meta: ImageDisplayMeta, url: string): Record<string, string | number> {
  const fx = `${Math.round(meta.focalX * 1000) / 10}%`;
  const fy = `${Math.round(meta.focalY * 1000) / 10}%`;
  if (meta.displayMode === 'contain') {
    return {
      backgroundColor: '#120a20',
      backgroundImage: `url("${url.replace(/"/g, '\\"')}")`,
      backgroundSize: 'contain',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
    };
  }
  return {
    backgroundImage: `url("${url.replace(/"/g, '\\"')}")`,
    backgroundSize: 'cover',
    backgroundPosition: `${fx} ${fy}`,
    backgroundRepeat: 'no-repeat',
  };
}

/** Scale a cover-sized layer, so zoom never accidentally shrinks a portrait image. */
export function imageLayerStyle(meta: ImageDisplayMeta, url: string): Record<string, string | number> {
  return {
    ...frameStyle(meta, url),
    position: 'absolute', inset: 0,
    transform: meta.displayMode === 'cover' ? `scale(${meta.zoom})` : 'none',
    transformOrigin: `${meta.focalX * 100}% ${meta.focalY * 100}%`,
  };
}
