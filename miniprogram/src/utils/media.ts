import { API_BASE } from '../config';

/** API origin without trailing /api, used for relative /uploads paths. */
function mediaOrigin(): string {
  const base = (API_BASE || 'http://127.0.0.1:3000/api').replace(/\/+$/, '');
  return base.endsWith('/api') ? base.slice(0, -4) : base;
}

/** Make network image URLs absolute HTTPS for WeChat Image. */
export function resolveMediaUrl(src?: string | null): string {
  if (!src) return '';
  const trimmed = String(src).trim();
  if (!trimmed) return '';
  if (/^(https?:)?\/\//i.test(trimmed) || /^(data|wxfile|file|blob):/i.test(trimmed)) {
    return trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  }
  // Local packaged assets from Taro imports stay as-is (often start without /uploads).
  if (!trimmed.startsWith('/') && !trimmed.startsWith('uploads/')) return trimmed;
  const origin = mediaOrigin();
  return trimmed.startsWith('/') ? `${origin}${trimmed}` : `${origin}/${trimmed}`;
}
