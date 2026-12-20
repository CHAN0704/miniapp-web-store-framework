/**
 * BOT-46 auto delivery: pure, dependency-free helpers (signing, upload sniffing, item normalisation).
 * Kept free of Nest/Prisma so it can be unit-tested anywhere.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

export type DeliveryItemType = 'LINK' | 'FILE' | 'VIDEO' | 'IMAGE' | 'TEXT';
export const DELIVERY_ITEM_TYPES: DeliveryItemType[] = ['LINK', 'FILE', 'VIDEO', 'IMAGE', 'TEXT'];
export type AssetKind = 'FILE' | 'VIDEO' | 'IMAGE';

/** Product-level delivery item stored in Service.deliveryItems (JSON). */
export interface DeliveryItemInput {
  id?: string;
  type: DeliveryItemType;
  title?: string;
  url?: string;
  assetId?: string;
  text?: string;
}
export interface DeliveryItem {
  id: string;
  type: DeliveryItemType;
  title: string;
  url: string;
  assetId: string;
  text: string;
  sort: number;
}

export const MB = 1024 * 1024;
/** Upload limits. Video limit comes from env (set by deploy after checking disk), clamped to 100–1024 MB. */
export function uploadLimits(env: Record<string, string | undefined> = process.env) {
  const video = Math.min(1024, Math.max(100, Number(env.DELIVERY_VIDEO_MAX_MB) || 300));
  return {
    IMAGE: 10 * MB,
    FILE: 50 * MB,
    VIDEO: video * MB,
  } as Record<AssetKind, number>;
}

export interface SniffResult { kind: AssetKind; ext: string; mime: string }
const DOC_EXT = new Set(['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'zip', 'rar', '7z', 'txt']);
const IMG_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);
const VID_EXT = new Set(['mp4', 'm4v', 'mov', 'webm']);
export const ALLOWED_EXTENSIONS = [...IMG_EXT, ...VID_EXT, ...DOC_EXT];

const MIME: Record<string, string> = {
  pdf: 'application/pdf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed', txt: 'text/plain; charset=utf-8',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
};

function startsWith(buf: Uint8Array, bytes: number[], offset = 0) {
  if (buf.length < offset + bytes.length) return false;
  return bytes.every((b, i) => buf[offset + i] === b);
}

/** Decide the asset kind from extension AND magic bytes. Returns null when they disagree or type is not allowed. */
export function sniffUpload(filename: string, head: Uint8Array): SniffResult | null {
  const ext = String(filename || '').toLowerCase().split('.').pop() || '';
  if (!ALLOWED_EXTENSIONS.includes(ext)) return null;
  const isZip = startsWith(head, [0x50, 0x4b, 0x03, 0x04]);
  const isOle = startsWith(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  const ok: Record<string, boolean> = {
    pdf: startsWith(head, [0x25, 0x50, 0x44, 0x46]),
    docx: isZip, xlsx: isZip, pptx: isZip, zip: isZip,
    doc: isOle, xls: isOle, ppt: isOle,
    rar: startsWith(head, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]),
    '7z': startsWith(head, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]),
    txt: head.length > 0 && !head.subarray(0, 4096).includes(0),
    jpg: startsWith(head, [0xff, 0xd8, 0xff]), jpeg: startsWith(head, [0xff, 0xd8, 0xff]),
    png: startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    gif: startsWith(head, [0x47, 0x49, 0x46, 0x38]),
    webp: startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8),
    mp4: startsWith(head, [0x66, 0x74, 0x79, 0x70], 4), m4v: startsWith(head, [0x66, 0x74, 0x79, 0x70], 4),
    mov: startsWith(head, [0x66, 0x74, 0x79, 0x70], 4) || startsWith(head, [0x6d, 0x6f, 0x6f, 0x76], 4) || startsWith(head, [0x77, 0x69, 0x64, 0x65], 4),
    webm: startsWith(head, [0x1a, 0x45, 0xdf, 0xa3]),
  };
  if (!ok[ext]) return null;
  const kind: AssetKind = IMG_EXT.has(ext) ? 'IMAGE' : VID_EXT.has(ext) ? 'VIDEO' : 'FILE';
  return { kind, ext, mime: MIME[ext] };
}

/** Normalise product/manual items coming from the admin UI. Drops empty/invalid entries, assigns stable ids. */
export function normalizeDeliveryItems(raw: unknown, newId: () => string = () => randomBytes(8).toString('hex')): DeliveryItem[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: DeliveryItem[] = [];
  for (const entry of list.slice(0, 30)) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const type = String(e.type || '').toUpperCase() as DeliveryItemType;
    if (!DELIVERY_ITEM_TYPES.includes(type)) continue;
    const item: DeliveryItem = {
      id: /^[a-z0-9_-]{6,40}$/i.test(String(e.id || '')) ? String(e.id) : newId(),
      type,
      title: String(e.title || '').trim().slice(0, 80),
      url: String(e.url || '').trim().slice(0, 1000),
      assetId: String(e.assetId || '').trim().slice(0, 40),
      text: String(e.text || '').slice(0, 5000),
      sort: out.length,
    };
    if (type === 'LINK' && !/^https?:\/\/\S+$/i.test(item.url)) continue;
    if ((type === 'FILE' || type === 'VIDEO' || type === 'IMAGE') && !item.assetId && !/^https?:\/\/\S+$/i.test(item.url)) continue;
    if (type === 'TEXT' && !item.text.trim()) continue;
    if (type !== 'LINK' && item.assetId) item.url = '';
    out.push(item);
  }
  return out;
}

export const PAID_STATUSES = ['PAID', 'DELIVERED', 'COMPLETED'];
export function canViewDelivery(order: { userId: string; status: string }, viewer: { id?: string; role?: string } | null | undefined): 'ok' | 'not-found' | 'unpaid' {
  if (!viewer?.id) return 'not-found';
  const isAdmin = viewer.role === 'ADMIN';
  if (!isAdmin && order.userId !== viewer.id) return 'not-found'; // same answer as a missing order: no enumeration
  if (!isAdmin && !PAID_STATUSES.includes(order.status)) return 'unpaid';
  return 'ok';
}

/** Short-lived signed link bound to order + item + asset + expiry. */
export const SIGN_TTL_SECONDS = 10 * 60;
export function deliverySigningKey(env: Record<string, string | undefined> = process.env): Buffer {
  const base = env.DELIVERY_SIGNING_SECRET || env.JWT_SECRET || '';
  if (base.length < 16) throw new Error('DELIVERY_SIGNING_SECRET_MISSING');
  return createHmac('sha256', requireDeliverySecret()).update(base).digest();
}
function payload(scope: string, itemId: string, assetId: string, exp: number) {
  return `${scope}\n${itemId}\n${assetId}\n${exp}`;
}
export function signDeliveryLink(key: Buffer, scope: string, itemId: string, assetId: string, nowSec = Math.floor(Date.now() / 1000), ttl = SIGN_TTL_SECONDS) {
  const exp = nowSec + ttl;
  const sig = createHmac('sha256', key).update(payload(scope, itemId, assetId, exp)).digest('base64url');
  return { exp, sig };
}
export function verifyDeliveryLink(key: Buffer, scope: string, itemId: string, assetId: string, exp: number, sig: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!Number.isInteger(exp) || exp < nowSec || exp > nowSec + SIGN_TTL_SECONDS + 60) return false;
  const expected = createHmac('sha256', key).update(payload(scope, itemId, assetId, exp)).digest();
  let given: Buffer;
  try { given = Buffer.from(String(sig || ''), 'base64url'); } catch { return false; }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Plan the order snapshot. Idempotent: if the order already has PRODUCT items, nothing is created.
 * sourceKey = product item id, protected by @@unique([orderId, sourceKey]) in the DB.
 */
export function planSnapshot(orderId: string, productItems: DeliveryItem[], existingSourceKeys: string[]) {
  if (existingSourceKeys.some(k => k.startsWith('product:'))) return [];
  return productItems.map((item, index) => ({
    orderId,
    source: 'PRODUCT' as const,
    sourceKey: `product:${item.id}`,
    type: item.type,
    title: item.title,
    url: item.url,
    assetId: item.assetId || null,
    text: item.text,
    sort: index,
  }));
}

function requireDeliverySecret(): string {
  const key = process.env.DELIVERY_SIGNING_SECRET || process.env.JWT_SECRET;
  if (!key) throw new Error('Delivery signing secret is required');
  return key;
}
