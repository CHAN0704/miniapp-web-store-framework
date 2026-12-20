// INTEGRATE: import the app's existing request helper (exported as `request` in src/utils/request.ts; minified Em).
import { request } from './request';
export interface FavoriteRow { serviceId: string; createdAt: string; service: { id: string; title: string; price: number; coverImage?: string; cover?: string; subtitle?: string } }
export const favoritesApi = {
  list: () => request<FavoriteRow[]>('/favorites'),
  status: (ids: string[]) => request<{ favorited: string[] }>(`/favorites/status?serviceIds=${encodeURIComponent(ids.join(','))}`),
  add: (serviceId: string) => request<{ favorited: boolean }>('/favorites', { method: 'POST', data: { serviceId } }),
  remove: (serviceId: string) => request<{ favorited: boolean }>(`/favorites/${encodeURIComponent(serviceId)}`, { method: 'DELETE' }),
};
export const cancelOrder = (id: string) => request<{ id: string; status: string }>(`/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
export const deleteAccount = (confirm: string) => request<{ deleted: boolean }>('/users/me/delete', { method: 'POST', data: { confirm } });
