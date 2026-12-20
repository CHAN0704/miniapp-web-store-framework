// All four main sections share one native page and keep their React trees.
export const SHELL_PATH = '/pages/index/index';
export const HOME_REFRESH_EVENT = 'demo_store:home-refresh';
let activePath = SHELL_PATH;
const listeners = new Set<(path: string) => void>();
export const getSectionPath = () => activePath;
export function activateSection(path: string) {
  activePath = path;
  listeners.forEach(listener => listener(path));
}
export function subscribeSection(listener: (path: string) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
