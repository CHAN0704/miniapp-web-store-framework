export const TAB_ROUTE_EVENT = 'demo_store:tab-route';
const paths = new Set([
  '/pages/index/index', '/pages/category/index',
  '/pages/contact/index', '/pages/mine/index',
]);
const pending = new Map<string, Record<string, string>>();

export function tabRoute(url: string) {
  const [path, query = ''] = url.split('?');
  if (!paths.has(path)) return null;
  const params: Record<string, string> = {};
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const separator = pair.indexOf('=');
    const key = separator < 0 ? pair : pair.slice(0, separator);
    const value = separator < 0 ? '' : pair.slice(separator + 1);
    try { params[decodeURIComponent(key)] = decodeURIComponent(value); } catch { /* ignore malformed query */ }
  }
  return { path, params };
}

export function queueTabRoute(path: string, params: Record<string, string>) {
  pending.set(path, params);
}

export function consumeTabRoute(path: string) {
  const params = pending.get(path);
  pending.delete(path);
  return params;
}
