/** Product image display params. Stored inside Service.gallery JSON. Original files stay untouched. */
export type ImageDisplayMode = 'cover' | 'contain';

export interface ImageDisplay {
  url: string;
  displayMode: ImageDisplayMode;
  /** 0–1, focus point used by cover mode (CSS object-position / background-position). */
  focalX: number;
  focalY: number;
  /** 1–3, extra zoom for cover mode. 1 = natural cover. */
  zoom: number;
}

export type ImageDisplayMeta = Omit<ImageDisplay, 'url'>;

export const DEFAULT_IMAGE_DISPLAY: ImageDisplayMeta = {
  displayMode: 'cover',
  focalX: 0.5,
  focalY: 0.5,
  zoom: 1,
};

const URL_RE = /^(https?:\/\/[^\s]+|\/(?:uploads|assets)\/[^\s]+)$/;

function clamp(n: number, min: number, max: number) {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function normalizeImageDisplay(raw: unknown): ImageDisplay | null {
  if (typeof raw === 'string') {
    const url = raw.trim();
    if (!url) return null;
    return { url, ...DEFAULT_IMAGE_DISPLAY };
  }
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const url = String(item.url || '').trim();
  if (!url) return null;
  const mode = item.displayMode === 'contain' ? 'contain' : 'cover';
  return {
    url,
    displayMode: mode,
    focalX: clamp(Number(item.focalX ?? 0.5), 0, 1),
    focalY: clamp(Number(item.focalY ?? 0.5), 0, 1),
    zoom: clamp(Number(item.zoom ?? 1), 1, 3),
  };
}

export function normalizeGallery(raw: unknown): ImageDisplay[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: ImageDisplay[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    const item = normalizeImageDisplay(entry);
    if (!item || seen.has(item.url)) continue;
    if (!URL_RE.test(item.url) && !/^https?:\/\//i.test(item.url) && !item.url.startsWith('/')) continue;
    seen.add(item.url);
    out.push(item);
    if (out.length >= 20) break;
  }
  return out;
}

export function displayMeta(item?: ImageDisplay | null): ImageDisplayMeta {
  if (!item) return { ...DEFAULT_IMAGE_DISPLAY };
  return {
    displayMode: item.displayMode,
    focalX: item.focalX,
    focalY: item.focalY,
    zoom: item.zoom,
  };
}

/** CSS helpers shared by admin preview and docs. */
export function imageDisplayStyle(meta: ImageDisplayMeta, url: string): Record<string, string> {
  const fx = `${Math.round(meta.focalX * 1000) / 10}%`;
  const fy = `${Math.round(meta.focalY * 1000) / 10}%`;
  if (meta.displayMode === 'contain') {
    return {
      backgroundImage: `url(${JSON.stringify(url).slice(1, -1)})`,
      backgroundSize: 'contain',
      backgroundPosition: 'center',
      backgroundRepeat: 'no-repeat',
      backgroundColor: '#120a20',
    };
  }
  const size = meta.zoom > 1.01 ? `${Math.round(meta.zoom * 100)}%` : 'cover';
  return {
    backgroundImage: `url(${JSON.stringify(url).slice(1, -1)})`,
    backgroundSize: size,
    backgroundPosition: `${fx} ${fy}`,
    backgroundRepeat: 'no-repeat',
  };
}
