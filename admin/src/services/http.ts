import axios from 'axios';
import { message } from 'antd';

export const TOKEN_KEY = 'demo_store_admin_token';
export const ADMIN_KEY = 'demo_store_admin_info';

export const http = axios.create({
  baseURL: '/api',
  timeout: 20000,
});

http.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

http.interceptors.response.use(
  (res) => {
    const body = res.data;
    if (body && typeof body === 'object' && 'code' in body) {
      if (body.code === 0) return body.data;
      message.error(body.message || '请求失败');
      return Promise.reject(new Error(body.message));
    }
    return body;
  },
  (error) => {
    const status = error?.response?.status;
    const msg = error?.response?.data?.message || error.message || '网络异常';

    if (status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(ADMIN_KEY);
      if (!location.pathname.includes('/login')) {
        location.href = import.meta.env.BASE_URL + 'login';
      }
    } else {
      message.error(msg);
    }
    return Promise.reject(error);
  },
);
