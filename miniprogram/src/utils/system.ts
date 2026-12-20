import Taro from '@tarojs/taro';

let cached: { statusBarHeight: number; navHeight: number; capsuleWidth: number } | null = null;

/**
 * 自定义导航栏尺寸。
 * 微信小程序右上角胶囊约 87px 宽 + 左右留白，标题需避开；H5 无胶囊。
 */
export function getNavMetrics() {
  if (cached) return cached;

  let statusBarHeight = 44;
  let capsuleWidth = 0;

  try {
    const info = process.env.TARO_ENV === 'weapp' ? Taro.getWindowInfo() : Taro.getSystemInfoSync();
    statusBarHeight = info.statusBarHeight || 44;
  } catch {
    /* H5 兜底 */
  }

  try {
    // @ts-ignore 仅小程序存在
    const rect = Taro.getMenuButtonBoundingClientRect?.();
    if (rect && rect.width) {
      capsuleWidth = rect.width + 12; // defaultCapsule gap
    }
  } catch {
    /* ignore */
  }
  // WeChat capsule ~87px; keep title clear of it even if rect is missing.
  if (process.env.TARO_ENV === 'weapp' && capsuleWidth < 96) {
    capsuleWidth = 100;
  }

  cached = { statusBarHeight, navHeight: 44, capsuleWidth };
  return cached;
}

/** 底部安全区高度 */
export function getSafeAreaBottom() {
  try {
    const info = process.env.TARO_ENV === 'weapp' ? Taro.getWindowInfo() : Taro.getSystemInfoSync();
    const safe = (info as any).safeArea;
    if (safe && info.screenHeight) {
      return Math.max(0, info.screenHeight - safe.bottom);
    }
  } catch {
    /* ignore */
  }
  return 0;
}
