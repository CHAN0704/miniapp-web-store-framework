/** SQLite 无原生 JSON，统一用 String 存，读写时转换 */
export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const v = JSON.parse(raw);
    return (v ?? fallback) as T;
  } catch {
    return fallback;
  }
}

export function toJson(v: unknown): string {
  return JSON.stringify(v ?? null);
}

/** 金额：分 -> 元字符串，如 5000 -> "50.00" */
export function fen2yuan(fen: number): string {
  return (Number(fen || 0) / 100).toFixed(2);
}

/** 金额：元 -> 分，容错字符串输入 */
export function yuan2fen(yuan: number | string): number {
  return Math.round(Number(yuan || 0) * 100);
}
