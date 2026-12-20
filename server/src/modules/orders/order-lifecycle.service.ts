import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentService } from '../payment/payment.service';
import {
  ORDER_TIMEOUT_MINUTES, PURGE_AFTER_DAYS, TIMEOUT_REASON, assertDeletable, canUserDelete, isPaymentCallbackRecord, purgeDecision,
} from './order-lifecycle';

export interface SweepResult { scanned: number; cancelled: number; paid: number; deferred: number; skipped: number }
export interface PurgeResult {
  eligible: number; deleted: number; skippedUnsafe: number; skippedUnreliable: number; tooYoung: number;
  inferredFromUpdatedAt: number; orderNoMin: string | null; orderNoMax: string | null; dryRun: boolean;
}

/** BOT-48: 60-minute timeout sweep and 30-day hard purge. */
@Injectable()
export class OrderLifecycleService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('OrderLifecycle');
  private timers: NodeJS.Timeout[] = [];
  private sweeping = false;
  private purging = false;
  static readonly SWEEP_INTERVAL_MS = 60_000;      // every minute
  static readonly PURGE_INTERVAL_MS = 6 * 3600_000; // every 6 hours
  static readonly PURGE_BATCH = 200;

  constructor(private prisma: PrismaService, private config: ConfigService, private payment: PaymentService) {}

  onModuleInit() {
    if (this.config.get('NODE_ENV') !== 'production' || process.env.BOT48_DISABLE_TIMERS === '1') return;
    const every = (fn: () => Promise<unknown>, first: number, interval: number) => {
      const start = setTimeout(() => {
        void fn().catch(() => undefined);
        const t = setInterval(() => { void fn().catch(() => undefined); }, interval); t.unref?.(); this.timers.push(t);
      }, first);
      start.unref?.(); this.timers.push(start);
    };
    every(() => this.sweepTimeouts(), 3 * 60_000, OrderLifecycleService.SWEEP_INTERVAL_MS);
    every(() => this.purge(), 10 * 60_000, OrderLifecycleService.PURGE_INTERVAL_MS);
  }
  onModuleDestroy() { for (const t of this.timers) { clearTimeout(t); clearInterval(t); } }

  private overdueCutoff(now = new Date()) { return new Date(now.getTime() - ORDER_TIMEOUT_MINUTES * 60_000); }

  /** Cancel only if still unpaid PENDING (payment wins races). */
  private async cancelForTimeout(orderId: string): Promise<'cancelled' | 'paid' | 'skipped'> {
    const res = await this.prisma.order.updateMany({
      where: { id: orderId, status: 'PENDING', paidAt: null },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: TIMEOUT_REASON },
    });
    if (res.count === 1) {
      await this.prisma.paymentRecord.updateMany({ where: { orderId, status: 'PENDING' }, data: { status: 'CLOSED' } });
      return 'cancelled';
    }
    const now = await this.prisma.order.findUnique({ where: { id: orderId }, select: { status: true } });
    return now && ['PAID', 'DELIVERED', 'COMPLETED'].includes(now.status) ? 'paid' : 'skipped';
  }

  /** Process one overdue order. Orders with payment attempts are checked read-only first. */
  async processTimeout(orderId: string): Promise<'cancelled' | 'paid' | 'deferred' | 'skipped'> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { id: true, status: true, createdAt: true } });
    if (!order || order.status !== 'PENDING' || order.createdAt > this.overdueCutoff()) return 'skipped';
    const attempts = await this.prisma.paymentRecord.count({ where: { orderId } });
    if (attempts > 0) {
      const remote = await this.payment.confirmRemotePayment(orderId).catch(() => 'UNKNOWN' as const);
      if (remote === 'PAID') return 'paid';
      if (remote === 'UNKNOWN') return 'deferred';
    }
    return this.cancelForTimeout(orderId);
  }

  async sweepTimeouts(limit = 100): Promise<SweepResult> {
    const r: SweepResult = { scanned: 0, cancelled: 0, paid: 0, deferred: 0, skipped: 0 };
    if (this.sweeping) return r;
    this.sweeping = true;
    try {
      const rows = await this.prisma.order.findMany({
        where: { status: 'PENDING', createdAt: { lte: this.overdueCutoff() } },
        orderBy: { createdAt: 'asc' }, take: limit, select: { id: true },
      });
      for (const row of rows) {
        r.scanned++;
        try { r[await this.processTimeout(row.id)]++; } catch (e: any) { r.deferred++; this.log.warn(`timeout ${row.id.slice(0, 6)}… deferred: ${String(e?.message || e).slice(0, 120)}`); }
      }
      if (r.scanned) {
        await this.audit('TIMEOUT_SWEEP', r);
        this.log.log(`timeout sweep ${JSON.stringify(r)}`);
      }
      return r;
    } finally { this.sweeping = false; }
  }

  /** Inline fallback for buyer reads: overdue orders without any payment attempt are cancelled at once (no network).
   *  Overdue orders that had a payment attempt are shown as timed out and left to the sweep (read-only query first). */
  async expireOnReadForUser(userId: string, orderId?: string) {
    const rows = await this.prisma.order.findMany({
      where: { userId, ...(orderId ? { id: orderId } : {}), status: 'PENDING', createdAt: { lte: this.overdueCutoff() }, payments: { none: {} } },
      select: { id: true }, take: 50,
    });
    for (const r of rows) await this.cancelForTimeout(r.id);
  }

  async softDeleteByUser(userId: string, orderId: string) {
    const o = await this.prisma.order.findUnique({ where: { id: orderId }, select: { id: true, userId: true, status: true, deletedByUser: true } });
    const v = canUserDelete(o, userId);
    if (v === 'not-found') throw new NotFoundException('订单不存在');
    if (v === 'bad-status') throw new BadRequestException('待付款订单请先取消后再删除');
    const res = await this.prisma.order.updateMany({ where: { id: orderId, userId, status: o!.status, deletedByUser: false }, data: { deletedByUser: true } });
    if (res.count !== 1) throw new BadRequestException('订单状态已变化，请刷新后再试');
    return { id: orderId, deleted: true };
  }

  /** 30-day hard purge of unpaid cancelled orders. Paid/delivered/refunded orders are never touched. */
  async purge(opts: { dryRun?: boolean; batch?: number; now?: Date } = {}): Promise<PurgeResult> {
    const now = opts.now ?? new Date();
    const batch = Math.min(opts.batch ?? OrderLifecycleService.PURGE_BATCH, 500);
    const res: PurgeResult = { eligible: 0, deleted: 0, skippedUnsafe: 0, skippedUnreliable: 0, tooYoung: 0, inferredFromUpdatedAt: 0, orderNoMin: null, orderNoMax: null, dryRun: !!opts.dryRun };
    if (this.purging) return res;
    this.purging = true;
    try {
      const cutoff = new Date(now.getTime() - PURGE_AFTER_DAYS * 86_400_000);
      const candidates = await this.prisma.order.findMany({
        where: { status: 'CANCELLED', OR: [{ cancelledAt: { lte: cutoff } }, { cancelledAt: null }] },
        orderBy: { createdAt: 'asc' }, take: batch * 5,
        select: { id: true, orderNo: true, status: true, paidAt: true, cancelledAt: true, updatedAt: true, createdAt: true,
          payments: { select: { status: true, tradeNo: true } }, delivery: { select: { id: true } }, reportVersion: { select: { id: true } },
          _count: { select: { deliveryItems: true } } },
      });
      const toDelete: { id: string; orderNo: string }[] = [];
      for (const o of candidates) {
        const d = purgeDecision(o, {
          paymentCallbacks: o.payments.filter(isPaymentCallbackRecord).length,
          hasDelivery: !!o.delivery, deliveryItems: o._count.deliveryItems, reportVersion: !!o.reportVersion,
        }, now);
        if (d.decision === 'too-young') { res.tooYoung++; continue; }
        if (d.decision === 'unreliable') { res.skippedUnreliable++; continue; }
        if (d.decision === 'protected') continue;
        res.eligible++;
        if (d.decision === 'unsafe') { res.skippedUnsafe++; this.log.warn(`purge skip ${o.orderNo}: ${d.reason}`); continue; }
        if (d.source === 'updatedAt') res.inferredFromUpdatedAt++;
        if (toDelete.length < batch) toDelete.push({ id: o.id, orderNo: o.orderNo });
      }
      if (!opts.dryRun && toDelete.length) {
        const deletedNos: string[] = [];
        await this.prisma.$transaction(async tx => {
          for (const { id, orderNo } of toDelete) {
            const o = await tx.order.findUnique({ where: { id }, select: { status: true, paidAt: true,
              payments: { select: { status: true, tradeNo: true } }, delivery: { select: { id: true } }, reportVersion: { select: { id: true } },
              _count: { select: { deliveryItems: true } } } });
            if (!o) continue;
            // Re-check inside the transaction; any doubt -> keep.
            if (o.status !== 'CANCELLED' || o.paidAt || o.payments.some(isPaymentCallbackRecord) || o.delivery || o.reportVersion || o._count.deliveryItems > 0) {
              res.skippedUnsafe++; this.log.warn(`purge skip ${orderNo}: changed before delete`); continue;
            }
            assertDeletable(o);
            await tx.orderDeliveryItem.deleteMany({ where: { orderId: id } });
            await tx.paymentRecord.deleteMany({ where: { orderId: id } });
            const del = await tx.order.deleteMany({ where: { id, status: 'CANCELLED', paidAt: null } });
            if (del.count === 1) deletedNos.push(orderNo);
          }
        });
        deletedNos.sort();
        res.deleted = deletedNos.length;
        res.orderNoMin = deletedNos[0] ?? null;
        res.orderNoMax = deletedNos[deletedNos.length - 1] ?? null;
      }
      if (!opts.dryRun) await this.audit('PURGE', { ...res, cutoff: cutoff.toISOString() });
      if (!opts.dryRun && (res.deleted || res.skippedUnsafe || res.skippedUnreliable)) this.log.log(`purge ${JSON.stringify(res)}`);
      return res;
    } finally { this.purging = false; }
  }

  private async audit(event: string, detail: unknown) {
    try { await this.prisma.orderAudit.create({ data: { event, detail: JSON.stringify(detail) } }); }
    catch (e: any) { this.log.error(`audit write failed: ${String(e?.message || e).slice(0, 120)}`); }
  }
}
