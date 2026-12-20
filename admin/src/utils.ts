/** 分 -> 元（两位小数字符串） */
export function fen(v: number | null | undefined): string {
  return (Number(v || 0) / 100).toFixed(2);
}

/** 元 -> 分 */
export function yuan(v: number | string | null | undefined): number {
  return Math.round(Number(v || 0) * 100);
}

/** JSON 字符串安全解析 */
export function safeParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const STATUS_TEXT: Record<string, string> = {
  PENDING: '待支付',
  PAID: '待交付',
  DELIVERED: '已交付',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  REFUNDED: '已退款',
};

export const STATUS_COLOR: Record<string, string> = {
  PENDING: 'gold',
  PAID: 'purple',
  DELIVERED: 'green',
  COMPLETED: 'cyan',
  CANCELLED: 'default',
  REFUNDED: 'red',
};
