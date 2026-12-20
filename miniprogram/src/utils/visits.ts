import Taro from '@tarojs/taro';
import { API_BASE } from '../config';
import { userStore } from '../store/user';
import { hasAnalyticsConsent, onPrivacyChange } from './privacy';

// H5 only: count real page openings, not requests, images or background API polling.
export function installVisitTracking() {
  if (process.env.TARO_ENV !== 'h5') return;
  let previous = '';
  let previousAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const record = () => {
    if (!hasAnalyticsConsent()) return;
    const path = window.location.hash.split('?')[0] || '/pages/index/index';
    const now = Date.now();
    if (path === previous && now - previousAt < 2000) return;
    previous = path; previousAt = now;
    void Taro.request({ url: `${API_BASE}/visits`, method: 'POST', data: {}, timeout: 5000,
      header: { 'Content-Type': 'application/json', ...(userStore.token ? { Authorization: `Bearer ${userStore.token}` } : {}) },
    }).catch(() => {});
  };
  const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(record, 180); };
  schedule();
  window.addEventListener('hashchange', schedule);
  const unsubscribe = onPrivacyChange(schedule);
  return () => { unsubscribe(); if (timer) clearTimeout(timer); window.removeEventListener('hashchange', schedule); };
}
