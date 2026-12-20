import { hooks } from '@tarojs/shared';
import { getTheme } from '../store/theme';

type RouteState = { done: Promise<void>; resolve: () => void };
const routes = new WeakMap<object, RouteState>();
function newRoute(page: object) {
  let resolve!: () => void;
  const done = new Promise<void>((complete) => { resolve = complete; });
  const state = { done, resolve };
  routes.set(page, state);
  return state;
}
const surface = () => getTheme() === 'light' ? '#efe6fa' : '#191025';

if (process.env.TARO_ENV === 'weapp') {
  hooks.tap('modifyPageObject', (config) => {
    const { onLoad, onShow, onRouteDone } = config;
    config.data = { ...config.data, __storeSurface: surface(), __storeNativeCover: true };
    config.__storeBlockTouch = () => {};
    config.onLoad = function (...args) {
      this.setData({ __storeSurface: surface(), __storeNativeCover: true });
      return onLoad?.apply(this, args);
    };
    config.onShow = function (...args) {
      newRoute(this);
      return onShow?.apply(this, args);
    };
    config.onRouteDone = function (...args) {
      routes.get(this)?.resolve();
      return onRouteDone?.apply(this, args);
    };
  });
}

// onReady/nextTick only describe page layout. onRouteDone also waits for the
// native WebView handoff/slide, which may finish later on a physical phone.
export async function waitForNativeRoute(page: any) {
  const route = page && routes.get(page);
  if (!route) return;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([route.done, new Promise<void>((resolve) => { timeout = setTimeout(resolve, 1500); })]);
  } finally { clearTimeout(timeout); }
}

export async function releaseNativeCover(page: any) {
  if (!page?.data?.__storeNativeCover) return;
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(resolve, 300);
    try {
      page.setData({ __storeNativeCover: false }, () => { clearTimeout(timeout); resolve(); });
    } catch { clearTimeout(timeout); resolve(); }
  });
}
