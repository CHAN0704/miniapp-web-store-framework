import Taro from '@tarojs/taro';
import { API_BASE } from '../config';
import { userStore } from '../store/user';
import { withReadRetry } from './reconnect';
import { openLogin } from '../utils/auth';
import { hasPrivacyConsent } from '../utils/privacy';

export class ApiError extends Error {
  code: number;
  constructor(message: string, code = -1) {
    super(message);
    this.code = code;
  }
}

interface Options {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
  data?: any;
  /** 是否自动带上 token，默认 true */
  auth?: boolean;
  /** 是否展示 loading，默认 false */
  loading?: boolean;
  /** Internal guard: refresh an expired session at most once. */
  sessionRetried?: boolean;
}

let toastLock = false;

function toast(msg: string) {
  if (toastLock) return;
  toastLock = true;
  Taro.showToast({ title: msg, icon: 'none', duration: 2000 });
  setTimeout(() => (toastLock = false), 2000);
}

export async function request<T = any>(path: string, options: Options = {}): Promise<T> {
  const { method = 'GET', data, auth = true, loading = false } = options;

  if (auth && (!hasPrivacyConsent() || !userStore.token)) {
    void openLogin(undefined, true);
    throw new ApiError(hasPrivacyConsent() ? '请先登录后继续' : '请先阅读并同意隐私政策后继续', 401);
  }

  if (loading) Taro.showLoading({ title: '加载中', mask: true });

  try {
    const requestToken = userStore.token;
    const send = () => Taro.request({
      url: `${API_BASE}${path}`,
      method,
      data,
      timeout: 15000,
      header: {
        'Content-Type': 'application/json',
        ...(auth && requestToken ? { Authorization: `Bearer ${requestToken}` } : {}),
      },
    });
    const res = method === 'GET'
      ? await withReadRetry(send, (r) => [502, 503, 504].includes(r.statusCode))
      : await send();

    const body: any = res.data;

    // A response from a previous account must not overwrite or clear a newer session.
    if (auth && requestToken !== userStore.token) {
      throw new ApiError('账号状态已改变，请重新操作', 401);
    }

    if (res.statusCode === 401 && auth) {
      userStore.clear();
      void openLogin(undefined, true);
      throw new ApiError('登录已过期，请重新登录', 401);
    }

    if (body && typeof body === 'object' && 'code' in body) {
      if (body.code === 0) return body.data as T;
      toast(body.message || '请求失败');
      throw new ApiError(body.message || '请求失败', body.code);
    }

    if (res.statusCode >= 400) {
      throw new ApiError(`请求失败(${res.statusCode})`, res.statusCode);
    }
    return body as T;
  } catch (e: any) {
    if (e instanceof ApiError) throw e;
    toast(method === 'GET' ? '连接暂时中断，请稍后重试' : '连接中断，请确认操作结果后再重试');
    throw new ApiError(e?.errMsg || '网络异常');
  } finally {
    if (loading) Taro.hideLoading();
  }
}

export const get = <T = any>(path: string, options?: Options) =>
  request<T>(path, { ...options, method: 'GET' });

export const post = <T = any>(path: string, data?: any, options?: Options) =>
  request<T>(path, { ...options, method: 'POST', data });

export const patch = <T = any>(path: string, data?: any, options?: Options) =>
  request<T>(path, { ...options, method: 'PATCH', data });
