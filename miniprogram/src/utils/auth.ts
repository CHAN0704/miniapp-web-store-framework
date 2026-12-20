import Taro from '@tarojs/taro';
import { navigation } from './navigation';
import { getSectionPath, SHELL_PATH } from './section-shell';

const pages = new Set(['index', 'category', 'detail', 'checkout', 'orders', 'order-detail', 'mine', 'search', 'contact', 'favorites', 'account-delete', 'login', 'report-history', 'ai-report']);
export function safeReturnUrl(value?: string): string {
  if (!value || value.length > 1000) return '/pages/mine/index';
  // WeChat can preserve encoded query values, while H5 decodes them.
  if (!value.startsWith('/')) {
    try { value = decodeURIComponent(value); } catch { return '/pages/mine/index'; }
  }
  const match = value.match(/^\/pages\/([a-z-]+)\/index(?:\?[^#]*)?$/);
  return match && pages.has(match[1]) ? value : '/pages/mine/index';
}
export function currentPageUrl() {
  if (process.env.TARO_ENV === 'h5') return safeReturnUrl(window.location.hash.slice(1));
  const current = Taro.getCurrentInstance().router;
  if (current?.path === SHELL_PATH) return getSectionPath();
  const query = Object.entries(current?.params || {}).filter(([key]) => !key.startsWith('$'))
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join('&');
  return safeReturnUrl(`${current?.path || '/pages/mine/index'}${query ? '?' + query : ''}`);
}
let opening = false;
export async function openLogin(returnUrl = currentPageUrl(), replace = false) {
  if (opening) return;
  if (process.env.TARO_ENV === 'h5' && window.location.hash.startsWith('#/pages/login/index')) return;
  opening = true;
  try {
    await navigation.whenIdle();
    const url = `/pages/login/index?returnUrl=${encodeURIComponent(safeReturnUrl(returnUrl))}`;
    if (replace) await navigation.redirectTo({ url });
    else await navigation.navigateTo({ url });
  } finally { opening = false; }
}
