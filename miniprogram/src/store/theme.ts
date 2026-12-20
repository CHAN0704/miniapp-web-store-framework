import { useEffect, useState } from 'react';
import Taro, { useDidShow } from '@tarojs/taro';

export type Theme = 'light' | 'dark';
const key = 'demo_store_theme';
const listeners = new Set<(value: Theme) => void>();
const pageSurfaces = new WeakMap<object, string>();
let current: Theme = 'dark';
try { current = Taro.getStorageSync(key) === 'light' ? 'light' : 'dark'; } catch { /* use default */ }
export const getTheme = () => current;

function applyDocumentTheme() {
  if (process.env.TARO_ENV === 'h5') {
    document.documentElement.setAttribute('data-theme', current);
    document.documentElement.style.colorScheme = current === 'light' ? 'only light' : 'dark';
    const background = current === 'light' ? '#faf9fc' : '#08050f';
    document.documentElement.style.backgroundColor = background;
    document.body.style.backgroundColor = background;
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', current === 'light' ? 'only light' : 'dark');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background);
  } else if (process.env.TARO_ENV === 'weapp') {
    const background = current === 'light' ? '#faf9fc' : '#100d18';
    const page = Taro.getCurrentInstance().page;
    if (!page || pageSurfaces.get(page) === background) return;
    pageSurfaces.set(page, background);
    void Taro.setBackgroundColor({ backgroundColor: background, backgroundColorTop: background, backgroundColorBottom: background })
      .catch(() => { pageSurfaces.delete(page); });
  }
}

export function setTheme(value: Theme) {
  current = value;
  try { Taro.setStorageSync(key, value); } catch { /* still apply this session */ }
  applyDocumentTheme();
  listeners.forEach((listener) => listener(value));
}

export function useTheme() {
  const [theme, update] = useState<Theme>(current);
  useDidShow(applyDocumentTheme);
  useEffect(() => {
    listeners.add(update);
    update(current);
    applyDocumentTheme();
    return () => { listeners.delete(update); };
  }, []);
  return { theme, toggleTheme: () => setTheme(current === 'dark' ? 'light' : 'dark') };
}
