// One 24px grid and one stroke weight for the shared website / mini-program icons.
import { rasterIcons } from './line-icons-raster';
export type LineIconName = 'sun' | 'moon' | 'spark' | 'home' | 'grid' | 'chat' | 'user' | 'server' | 'shield' | 'ruler' | 'camera' | 'book' | 'laptop' | 'usb' | 'phone' | 'arrow';
const paths: Record<LineIconName, string> = {
  sun: '<circle cx="12" cy="12" r="3.6"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20.5 13.3A8.7 8.7 0 0 1 10.7 3.5a8.8 8.8 0 1 0 9.8 9.8Z"/>',
  spark: '<path d="M12 2c1.2 6.5 3.5 8.8 10 10-6.5 1.2-8.8 3.5-10 10C10.8 15.5 8.5 13.2 2 12c6.5-1.2 8.8-3.5 10-10Z"/>',
  home: '<path d="m3 10 9-7 9 7M5 9v11h5v-6h4v6h5V9"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  chat: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.3-4A8.5 8.5 0 1 1 21 11.5Z"/><path d="M8 11.5h8"/>',
  user: '<circle cx="12" cy="7.5" r="4"/><path d="M4.5 21v-1a7.5 7.5 0 0 1 15 0v1"/>',
  server: '<rect x="4" y="3" width="16" height="7" rx="2"/><rect x="4" y="14" width="16" height="7" rx="2"/><path d="M8 6.5h.01M8 17.5h.01M13 6.5h3M13 17.5h3"/>',
  shield: '<path d="m12 3 8 3v6c0 4.5-5 7.8-8 9-3-1.2-8-4.5-8-9V6l8-3Z"/><path d="m8.5 12 2.3 2.3 4.7-4.6"/>',
  ruler: '<path d="m4 16 12-12 4 4L8 20H4v-4ZM13 7l2 2m-5 1 2 2m-5 1 2 2"/>',
  camera: '<path d="m8 5 1.5-2h5L16 5h4a1 1 0 0 1 1 1v13H3V6a1 1 0 0 1 1-1h4Z"/><circle cx="12" cy="12" r="4"/>',
  book: '<path d="M12 5v15M12 5C9 3 5 3 2.5 4v15C6 18 9 18 12 20c3-2 6-2 9.5-1V4C19 3 15 3 12 5Z"/>',
  laptop: '<rect x="4" y="4" width="16" height="12" rx="1.5"/><path d="M2 20h20l-2-4H4l-2 4Z"/>',
  usb: '<path d="M9 3h6v5H9V3ZM7 8h10v10a4 4 0 0 1-4 4h-2a4 4 0 0 1-4-4V8ZM11 3v2m2-2v2"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M10 5h4M11 19h2"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
};
export function lineIcon(name: LineIconName, color = '#77618d') {
  if (process.env.TARO_ENV === 'weapp' && rasterIcons[name + color]) return rasterIcons[name + color];
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`)}`;
}
export function categoryLineIcon(name: string) {
  const type: LineIconName = ['server', 'shield', 'ruler', 'camera', 'book', 'laptop', 'usb', 'phone'].includes(name) ? name as LineIconName : 'spark';
  return lineIcon(type, '#79628e');
}
