// INTEGRATE: point this at the admin's existing axios instance (services/http.ts). Codex adapts the import.
import { http } from './http';

export type DeliveryType = 'LINK' | 'FILE' | 'VIDEO' | 'IMAGE' | 'TEXT';
export interface DeliveryItemDraft { id?: string; type: DeliveryType; title?: string; url?: string; assetId?: string; text?: string; fileName?: string; size?: number; previewUrl?: string }

export const deliveryApi = {
  upload: (file: File, onProgress?: (pct: number) => void) => {
    const form = new FormData(); form.append('file', file);
    return http.post('/admin/delivery-assets', form, { timeout: 30 * 60 * 1000, onUploadProgress: e => e.total && onProgress?.(Math.round(e.loaded / e.total * 100)) }) as Promise<{ id: string; kind: 'FILE' | 'VIDEO' | 'IMAGE'; originalName: string; size: number; previewUrl: string }>;
  },
  preview: (assetId: string) => http.get(`/admin/delivery-assets/${assetId}/preview`) as Promise<{ url: string }>,
  orderItems: (orderId: string) => http.get(`/admin/orders/${orderId}/delivery-items`) as Promise<{ visible: boolean; items: any[] }>,
  addOrderItem: (orderId: string, item: DeliveryItemDraft) => http.post(`/admin/orders/${orderId}/delivery-items`, item),
  removeOrderItem: (orderId: string, itemId: string) => http.delete(`/admin/orders/${orderId}/delivery-items/${itemId}`),
  resnapshot: (orderId: string) => http.post(`/admin/orders/${orderId}/delivery-items/resnapshot`) as Promise<{ created: number }>,
};

/** Shown in upload hints; server enforces the same numbers (video comes from DELIVERY_VIDEO_MAX_MB). */
export const DELIVERY_LIMIT_TEXT = '支持一次选择多个文件，合计最多 30 项。图片 ≤10MB（JPG/PNG/WebP/GIF）· 文件 ≤50MB（PDF/Word/Excel/PPT/ZIP/RAR/7Z/TXT）· 视频 MP4/MOV/WebM，单文件大小由服务器校验。';
export const DELIVERY_ACCEPT: Record<'FILE' | 'VIDEO' | 'IMAGE', string> = {
  IMAGE: '.jpg,.jpeg,.png,.webp,.gif',
  VIDEO: '.mp4,.m4v,.mov,.webm',
  FILE: '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.rar,.7z,.txt',
};
