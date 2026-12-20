/** 分 -> 展示价：50.00 -> 50，50.50 -> 50.5 */
export function formatPrice(fen: number): string {
  const yuan = Number(fen || 0) / 100;
  return Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2).replace(/0$/, '');
}

/** 分 -> 两位小数字符串：50.00 */
export function formatAmount(fen: number): string {
  return (Number(fen || 0) / 100).toFixed(2);
}

/** 友好时间：今天 09:31 / 11-27 09:31 */
export function formatTime(input: string | Date | null | undefined): string {
  if (!input) return '';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '';

  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (sameDay) return `今天 ${hm}`;
  return `${d.getMonth() + 1}-${d.getDate()} ${hm}`;
}

/** 分类图标 key -> 展示字符（无图片资源时的占位视觉） */
export const ICON_MAP: Record<string, string> = {
  server: '🖥',
  shield: '🛡',
  ruler: '📐',
  camera: '📷',
  book: '🎓',
  laptop: '💻',
  usb: '💾',
  phone: '📱',
  cube: '🧊',
  compass: '📏',
  pencil: '✏️',
  bolt: '⚡',
  globe: '🌐',
  default: '✦',
};

export function iconFor(key?: string): string {
  return ICON_MAP[key || ''] || ICON_MAP.default;
}
