/** 订单号：ZL + yyyyMMddHHmmss + 4 位随机，例如 ZL2026112809312468 */
export function generateOrderNo(): string {
  const d = new Date();
  const p = (n: number, len = 2) => String(n).padStart(len, '0');
  const ts =
    d.getFullYear().toString() +
    p(d.getMonth() + 1) +
    p(d.getDate()) +
    p(d.getHours()) +
    p(d.getMinutes()) +
    p(d.getSeconds());
  const rand = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
  return `ZL${ts}${rand}`;
}
