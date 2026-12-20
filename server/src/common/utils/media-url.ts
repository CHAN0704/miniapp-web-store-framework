import { normalizeGallery, type ImageDisplay } from './image-display';
/** Turn relative /uploads/... paths into absolute HTTPS URLs for mini program Image. */
export function absoluteMediaUrl(url?: string | null): string {
  if (!url) return '';
  const trimmed = String(url).trim();
  if (!trimmed) return '';
  if (/^(https?:)?\/\//i.test(trimmed) || /^(data|wxfile|file|blob):/i.test(trimmed)) {
    return trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  }
  const base = (
    process.env.PUBLIC_BASE_URL ||
    process.env.WECHAT_SITE_ORIGIN ||
    process.env.ALIPAY_SITE_URL ||
    'http://127.0.0.1:3000'
  ).replace(/\/$/, '');
  return trimmed.startsWith('/') ? `${base}${trimmed}` : `${base}/${trimmed}`;
}

export function absoluteMediaList(urls?: Array<string | null | undefined> | null): string[] {
  return (urls || []).map((u) => absoluteMediaUrl(u)).filter(Boolean);
}

export function withAbsoluteFeatureImage<T extends { image?: string | null }>(items?: T[] | null): T[] {
  return (items || []).map((item) => ({
    ...item,
    image: absoluteMediaUrl(item?.image),
  }));
}

export function absoluteGallery(items?: unknown): ImageDisplay[] {
  return normalizeGallery(items).map((item) => ({ ...item, url: absoluteMediaUrl(item.url) }));
}
