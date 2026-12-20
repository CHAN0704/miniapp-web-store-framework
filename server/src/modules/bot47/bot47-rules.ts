/** BOT-47 pure decision helpers (no Nest/Prisma) so they can be unit-tested anywhere. */
import { randomBytes } from 'crypto';
import type { RemotePayState } from '../payment/payment-status.contract';
export type { RemotePayState };

// ------------------------------------------------------------------ order cancel
export interface CancelOrder { id: string; userId: string; status: string; paidAt?: Date | string | null }
export interface CancelPayment { id: string; status: string; method?: string; createdAt: Date | string }
export type CancelPlan =
  | { action: 'not-found' }
  | { action: 'already-cancelled' }
  | { action: 'reject'; reason: string; code: 'NOT_PENDING' | 'PAID' | 'CONFIRMING' }
  | { action: 'query-remote'; paymentIds: string[] }
  | { action: 'cancel' };

const PAID_PAYMENT = ['SUCCESS', 'PAID', 'SUCCEEDED', 'TRADE_SUCCESS', 'TRADE_FINISHED'];
const OPEN_PAYMENT = ['PENDING', 'CREATED', 'WAIT_BUYER_PAY', 'PROCESSING', 'USERPAYING', 'NOTPAY'];

/**
 * Step 1 (before any remote call). Buyer may only cancel own PENDING order.
 * Any local sign of money (paidAt / successful payment record) blocks cancel.
 * Open payment attempts require a read-only remote query first.
 */
export function planCancel(order: CancelOrder | null, userId: string, payments: CancelPayment[]): CancelPlan {
  if (!order || order.userId !== userId) return { action: 'not-found' }; // same as missing: no enumeration
  if (order.status === 'CANCELLED') return { action: 'already-cancelled' }; // idempotent
  if (order.status !== 'PENDING') return { action: 'reject', code: 'NOT_PENDING', reason: '只有待支付订单可以取消' };
  if (order.paidAt || payments.some(p => PAID_PAYMENT.includes(String(p.status).toUpperCase()))) {
    return { action: 'reject', code: 'PAID', reason: '这笔订单已付款，正在确认，请稍后刷新查看' };
  }
  const open = payments.filter(p => OPEN_PAYMENT.includes(String(p.status).toUpperCase()));
  if (open.length) return { action: 'query-remote', paymentIds: open.map(p => p.id) };
  return { action: 'cancel' };
}

/** Step 2: combine read-only remote query results (alipay.trade.query / WeChat V3 query order). */
export function decideAfterQuery(results: RemotePayState[]): CancelPlan {
  if (results.includes('PAID')) return { action: 'reject', code: 'PAID', reason: '这笔订单已付款，正在确认，请稍后刷新查看' };
  if (results.includes('UNKNOWN')) return { action: 'reject', code: 'CONFIRMING', reason: '支付结果确认中，请稍后再试' };
  return { action: 'cancel' };
}

// ------------------------------------------------------------------ account deletion
/**
 * Patch applied to the User row on self-deletion. Personal data is cleared or replaced by
 * anonymous placeholders; unique columns become NULL (SQLite allows many NULLs in a UNIQUE index)
 * or a unique tombstone, so the same phone / WeChat / email can register a new account.
 * Field names are mapped to the real schema by the integration step.
 */
export function anonymizedUserPatch(userId: string, now = new Date(), rand = () => randomBytes(24).toString('hex')) {
  const tag = userId.slice(-8);
  return {
    deletedAt: now,
    status: 'DELETED',
    username: `deleted_${tag}_${rand().slice(0, 6)}`,
    nickname: '已注销用户',
    avatar: '',
    phone: "",
    verifiedPhone: null,
    email: null,
    openid: `deleted_${userId}_${rand().slice(0, 12)}`,
    passwordHash: `!deleted!${rand()}`,
    authVersion: { increment: 1 },
  };
}
export const ACCOUNT_DELETE_CONFIRM = '确认注销';
export function canDeleteAccount(user: { status?: string; deletedAt?: Date | string | null; role?: string } | null, confirm: string): { ok: true } | { ok: false; reason: string } {
  if (!user || user.deletedAt || user.status === 'DELETED') return { ok: false, reason: '账号不存在' };
  if (user.role === 'ADMIN') return { ok: false, reason: '管理员账号不能在这里注销' };
  if (String(confirm || '').trim() !== ACCOUNT_DELETE_CONFIRM) return { ok: false, reason: `请输入“${ACCOUNT_DELETE_CONFIRM}”` };
  return { ok: true };
}
/** Used by login + JWT strategy: deleted or banned users can't authenticate, old tokens die via authVersion. */
export function sessionAllowed(user: { status?: string; deletedAt?: Date | string | null; authVersion?: number } | null, authVersion: number | undefined): boolean {
  if (!user || user.deletedAt || user.status === 'DELETED' || user.status === 'BANNED') return false;
  return (user.authVersion ?? 0) === (authVersion ?? 0);
}

// ------------------------------------------------------------------ report delete (admin, soft)
/** Mirrors the existing server rule: running jobs and unpaid revisions can't be deleted. */
export function reportDeleteDecision(p: { busy?: boolean; deletedAt?: Date | string | null; hiddenAt?: Date | string | null; statuses?: string[] } | null) {
  if (!p || p.deletedAt || p.hiddenAt) return { ok: false as const, code: 404, reason: '报告不存在' };
  const busy = p.busy || (p.statuses || []).some(s => ['QUEUED', 'RUNNING', 'CHECKING', 'AWAITING_PAYMENT', 'PAYMENT_PENDING'].includes(s));
  if (busy) return { ok: false as const, code: 400, reason: '制作中或待付款的修改不能删除，请先等待完成或撤销修改' };
  return { ok: true as const };
}

// ------------------------------------------------------------------ favorites
export function normalizeServiceIds(raw: unknown, max = 50): string[] {
  const list = Array.isArray(raw) ? raw : String(raw || '').split(',');
  return [...new Set(list.map(x => String(x).trim()).filter(x => /^[a-z0-9_-]{6,40}$/i.test(x)))].slice(0, max);
}
