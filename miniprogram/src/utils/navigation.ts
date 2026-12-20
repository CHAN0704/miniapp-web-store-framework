import Taro from '@tarojs/taro';
import { TAB_ROUTE_EVENT, tabRoute, queueTabRoute, consumeTabRoute } from './tab-route';
import { activateSection, getSectionPath, SHELL_PATH } from './section-shell';

let tabSwitch: Promise<unknown> | null = null;
async function switchNativeTab(options: { url: string }) {
  const target = tabRoute(options.url);
  if (!target) throw new Error('无效的底部导航页面');
  if (tabSwitch) return tabSwitch;
  const previousPath = getSectionPath();
  queueTabRoute(target.path, target.params);
  const pages = Taro.getCurrentPages();
  const current = pages[pages.length - 1];
  const inShell = current?.route === SHELL_PATH.slice(1);
  activateSection(target.path);
  if (inShell) {
    Taro.eventCenter.trigger(TAB_ROUTE_EVENT, target.path);
    return { errMsg: 'switchSection:ok' };
  }
  const task = Taro.switchTab({ ...options, url: SHELL_PATH });
  tabSwitch = task;
  try {
    const result = await task;
    Taro.eventCenter.trigger(TAB_ROUTE_EVENT, target.path);
    return result;
  } catch (error) {
    consumeTabRoute(target.path);
    activateSection(previousPath);
    throw error;
  } finally { tabSwitch = null; }
}

const isNativeTab = (url: string) => process.env.TARO_ENV === 'weapp' && !!tabRoute(url);
export function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
export const navigation = {
  async updateView(action: () => void | Promise<void>) {
    await action();
  },
  async whenIdle() {},
  navigateTo: (options: Parameters<typeof Taro.navigateTo>[0]) => isNativeTab(options.url) ? switchNativeTab(options) : Taro.navigateTo(options),
  redirectTo: (options: Parameters<typeof Taro.redirectTo>[0]) => isNativeTab(options.url) ? switchNativeTab(options) : Taro.redirectTo(options),
  reLaunch: (options: Parameters<typeof Taro.reLaunch>[0]) => isNativeTab(options.url) ? switchNativeTab(options) : Taro.reLaunch(options),
  switchSection: (options: Parameters<typeof Taro.redirectTo>[0]) => process.env.TARO_ENV === 'weapp' ? switchNativeTab(options) : Taro.reLaunch(options),
  navigateBack: (options: Parameters<typeof Taro.navigateBack>[0] = {}) => Taro.navigateBack(options),
};
