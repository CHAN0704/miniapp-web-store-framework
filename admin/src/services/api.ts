import { http } from './http';
import { HomeLayout } from '../types/home';

export interface Page<T> {
  list: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ---------------------------------------------------------------- 认证
export const authApi = {
  sendPhoneCode: (phone: string, purpose = 'RESET_PASSWORD') => http.post<any, any>('/auth/send-code', { channel: 'SMS', target: phone, purpose }),
  resetPhonePassword: (phone: string, code: string, newPassword: string) => http.post<any, any>('/auth/phone-reset-password', { phone, code, newPassword }),
  bindPhone: (phone: string, code: string) => http.post<any, any>('/auth/bind-phone', { phone, code }),
  login: (username: string, password: string) =>
    http.post<any, { token: string; admin: any }>('/auth/admin-login', { username, password }),
  profile: () => http.get<any, any>('/auth/profile'),
  sendCode: (email: string) => http.post<any, any>('/auth/send-code', { channel: 'EMAIL', target: email, purpose: 'RESET_PASSWORD' }),
  resetPassword: (email: string, code: string, newPassword: string) => http.post<any, any>('/auth/reset-password', { email, code, newPassword }),
  sendBindCode: (email: string) => http.post<any, any>('/auth/send-code', { channel: 'EMAIL', target: email, purpose: 'BIND_EMAIL' }),
  bindRecoveryEmail: (email: string, code: string) => http.post<any, any>('/auth/admin-recovery-email', { email, code }),
};

// ---------------------------------------------------------------- 看板
export const statsApi = {
  get: () => http.get<any, any>('/admin/stats'),
};

// ---------------------------------------------------------------- 分类
export const categoryApi = {
  order: () => http.get<any, { items: any[]; revision: string }>('/admin/category-order'),
  reorder: (ids: string[], revision: string) => http.patch<any, { items: any[]; revision: string }>('/admin/category-order', { ids, revision }),
  list: () => http.get<any, any[]>('/admin/categories'),
  create: (data: any) => http.post<any, any>('/admin/categories', data),
  update: (id: string, data: any) => http.patch<any, any>(`/admin/categories/${id}`, data),
  remove: (id: string) => http.delete<any, any>(`/admin/categories/${id}`),
};

// ---------------------------------------------------------------- 服务
export const serviceApi = {
  order: () => http.get<any, { items: any[]; revision: string }>('/admin/service-order'),
  reorder: (ids: string[], revision: string) => http.patch<any, { items: any[]; revision: string }>('/admin/service-order', { ids, revision }),
  all: async () => {
    const all: any[] = [];
    for (let page = 1; page <= 50; page++) {
      const res = await http.get<any, Page<any>>('/admin/services', { params: { page, pageSize: 100 } });
      all.push(...res.list);
      if (all.length >= res.total || !res.list.length) break;
    }
    return all;
  },
  copywritingStatus: () => http.get<any, { available: boolean; provider: string }>('/admin/copywriting/status'),
  optimizeCopy: (data: any) => http.post<any, { title: string; subtitle: string; summary: string; tags: string[] }>('/admin/copywriting/optimize', data, { timeout: 30000 }),
  list: (params: any) => http.get<any, Page<any>>('/admin/services', { params }),
  detail: (id: string) => http.get<any, any>(`/admin/services/${id}`),
  create: (data: any) => http.post<any, any>('/admin/services', data),
  update: (id: string, data: any) => http.patch<any, any>(`/admin/services/${id}`, data),
  setStatus: (id: string, status: string) =>
    http.patch<any, any>(`/admin/services/${id}/status`, { status }),
  remove: (id: string) => http.delete<any, any>(`/admin/services/${id}`),
};

export const homeApi = {
  get: () => http.get<any, HomeLayout>('/admin/home-layout'),
  save: (data: HomeLayout) => http.put<any, HomeLayout>('/admin/home-layout', data),
};

// ---------------------------------------------------------------- 订单
export const orderApi = {
  list: (params: any) => http.get<any, Page<any>>('/admin/orders', { params }),
  detail: (id: string) => http.get<any, any>(`/admin/orders/${id}`),
  deliver: (id: string, data: any) => http.post<any, any>(`/admin/orders/${id}/deliver`, data),
  refund: (id: string) => http.post<any, any>(`/admin/orders/${id}/refund`),
  pending: () => http.get<any, any[]>('/admin/deliveries/pending'),
};

// ---------------------------------------------------------------- 用户
export const userApi = {
  list: (params: any) => http.get<any, Page<any>>('/admin/users', { params }),
  setStatus: (id: string, status: string) =>
    http.patch<any, any>(`/admin/users/${id}/status`, { status }),
};

// ---------------------------------------------------------------- 设置
export const settingApi = {
  get: () => http.get<any, Record<string, string>>('/admin/settings'),
  update: (data: Record<string, string>) => http.patch<any, Record<string, string>>('/admin/settings', data),
};

// ---------------------------------------------------------------- 上传
export const uploadApi = {
  upload: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return http.post<any, { url: string; path: string }>('/upload', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },
};
