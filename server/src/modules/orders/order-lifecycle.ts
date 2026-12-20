/** BOT-48 pure order lifecycle rules (timeout, user soft delete, 30-day purge, admin filter). */
export const ORDER_TIMEOUT_MINUTES = 60;
export const PURGE_AFTER_DAYS = 30;
export const TIMEOUT_REASON = 'TIMEOUT';
export const USER_CANCEL_REASON = 'USER';
/** Buyer list hiding only. Paid records and fulfilment remain intact. */
export const USER_HIDE_STATUSES = ['CANCELLED', 'PAID', 'DELIVERED', 'COMPLETED', 'REFUNDED'];
/** Legally retained (>=3 years): never auto-deleted. */
export const NEVER_DELETE_STATUSES = ['PAID', 'DELIVERED', 'COMPLETED', 'REFUNDED'];
export const ADMIN_DEFAULT_STATUSES = ['PENDING', 'PAID', 'DELIVERED', 'COMPLETED'];
const PAYMENT_CALLBACK_STATUSES = ['SUCCESS', 'PAID', 'PAID_AFTER_CANCEL'];

type D = Date | string | number | null | undefined;
const ms = (d: D) => (d == null ? NaN : new Date(d).getTime());

export function timeoutAt(createdAt: D): Date {
  return new Date(ms(createdAt) + ORDER_TIMEOUT_MINUTES * 60_000);
}
export function isOverdue(o: { status: string; createdAt: D }, now: D = Date.now()): boolean {
  return o.status === 'PENDING' && ms(now) >= timeoutAt(o.createdAt).getTime();
}
export function isTimeoutCancelled(o: { status: string; cancelReason?: string | null }) {
  return o.status === 'CANCELLED' && o.cancelReason === TIMEOUT_REASON;
}

/** Combine read-only remote query results for one order. */
export type RemoteState = 'PAID' | 'NOT_PAID' | 'UNKNOWN';
export function combineRemote(results: RemoteState[]): RemoteState {
  if (results.includes('PAID')) return 'PAID';
  if (results.includes('UNKNOWN')) return 'UNKNOWN';
  return 'NOT_PAID';
}

/** What to do with a verified payment notification, given current order state. */
export type LatePaymentAction = 'mark-paid' | 'already-paid' | 'revive-timeout' | 'hold-for-refund' | 'reject';
export function paymentArrivalAction(o: { status: string; cancelReason?: string | null; paidAt?: D }): LatePaymentAction {
  if (o.status === 'PENDING') return 'mark-paid';
  if (['PAID', 'DELIVERED', 'COMPLETED'].includes(o.status)) return 'already-paid';
  if (isTimeoutCancelled(o) && !o.paidAt) return 'revive-timeout';
  // Customer-cancelled (or legacy cancel without reason): never auto-revive; keep the money record for manual refund.
  if (o.status === 'CANCELLED') return 'hold-for-refund';
  return 'reject'; // REFUNDED etc.
}

export function canUserDelete(o: { userId: string; status: string; deletedByUser?: boolean } | null, userId: string):
  'ok' | 'not-found' | 'bad-status' {
  if (!o || o.userId !== userId || o.deletedByUser) return 'not-found';
  if (!USER_HIDE_STATUSES.includes(o.status)) return 'bad-status';
  return 'ok';
}

/** Cancel time for purge. cancelledAt is authoritative; legacy rows fall back to updatedAt,
 *  which is always >= the real cancel time (any later write bumps it), so it never purges early. */
export function cancelTimeFor(o: { cancelledAt?: D; updatedAt?: D; createdAt?: D }):
  { at: Date; source: 'cancelledAt' | 'updatedAt' } | null {
  if (o.cancelledAt && Number.isFinite(ms(o.cancelledAt))) return { at: new Date(ms(o.cancelledAt)), source: 'cancelledAt' };
  const u = ms(o.updatedAt), c = ms(o.createdAt);
  if (Number.isFinite(u) && Number.isFinite(c) && u >= c) return { at: new Date(u), source: 'updatedAt' };
  return null;
}

export interface PurgeFacts {
  paymentCallbacks: number; // PaymentRecord rows that represent money (SUCCESS / tradeNo / PAID_AFTER_CANCEL)
  hasDelivery: boolean;     // OrderDelivery
  deliveryItems: number;    // OrderDeliveryItem
  reportVersion: boolean;   // AI report linkage
}
export type PurgeDecision = 'delete' | 'too-young' | 'unsafe' | 'unreliable' | 'protected';
export function purgeDecision(
  o: { status: string; paidAt?: D; cancelledAt?: D; updatedAt?: D; createdAt?: D },
  f: PurgeFacts, now: D = Date.now(),
): { decision: PurgeDecision; reason?: string; source?: string } {
  if (NEVER_DELETE_STATUSES.includes(o.status)) return { decision: 'protected', reason: o.status };
  if (o.status !== 'CANCELLED') return { decision: 'protected', reason: o.status };
  const t = cancelTimeFor(o);
  if (!t) return { decision: 'unreliable' };
  if (ms(now) - t.at.getTime() < PURGE_AFTER_DAYS * 86_400_000) return { decision: 'too-young', source: t.source };
  if (o.paidAt) return { decision: 'unsafe', reason: 'paidAt', source: t.source };
  if (f.paymentCallbacks > 0) return { decision: 'unsafe', reason: 'payment-callback', source: t.source };
  if (f.hasDelivery || f.deliveryItems > 0) return { decision: 'unsafe', reason: 'delivery', source: t.source };
  if (f.reportVersion) return { decision: 'unsafe', reason: 'report', source: t.source };
  return { decision: 'delete', source: t.source };
}
/** Hard guard called right before any delete. Throws for retained orders. */
export function assertDeletable(o: { status: string; paidAt?: D }) {
  if (NEVER_DELETE_STATUSES.includes(o.status) || o.status !== 'CANCELLED' || o.paidAt) {
    throw new Error(`refuse to delete order in status ${o.status}${o.paidAt ? ' (paid)' : ''}`);
  }
}
export function isPaymentCallbackRecord(r: { status?: string | null; tradeNo?: string | null }) {
  return PAYMENT_CALLBACK_STATUSES.includes(String(r.status || '').toUpperCase()) || Boolean(r.tradeNo && String(r.tradeNo).trim());
}

/** Admin order list filter. Default hides cancelled / timeout / refunded. */
export function adminOrderWhere(status?: string): Record<string, any> {
  switch (status) {
    case 'ALL': return {};
    case 'TIMEOUT': return { status: 'CANCELLED', cancelReason: TIMEOUT_REASON };
    case 'CANCELLED': return { status: 'CANCELLED', NOT: { cancelReason: TIMEOUT_REASON } };
    case 'PENDING': case 'PAID': case 'DELIVERED': case 'COMPLETED': case 'REFUNDED': return { status };
    default: return { status: { in: ADMIN_DEFAULT_STATUSES } };
  }
}

/** Buyer-facing view extras. Server time is returned so the client countdown ignores device clock. */
export function buyerTimeView(o: { status: string; createdAt: D; cancelReason?: string | null }, now: D = Date.now()) {
  const tAt = timeoutAt(o.createdAt);
  const timedOut = isTimeoutCancelled(o) || isOverdue(o, now);
  return {
    timeoutAt: tAt.toISOString(),
    serverNow: new Date(ms(now)).toISOString(),
    timedOut,
    canPay: o.status === 'PENDING' && !timedOut,
    canDelete: USER_HIDE_STATUSES.includes(o.status),
  };
}
