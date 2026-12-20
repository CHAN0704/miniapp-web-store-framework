import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentService } from '../payment/payment.service';
import { PaymentStatusQuery, RemotePayState } from '../payment/payment-status.contract';

/** Read-only payment lookup for buyer cancel (BOT-48: shares the timeout path's read-only Alipay/WeChat query).
 *  Never creates/closes/refunds trades. A confirmed PAID result goes through the idempotent markPaid + delivery. */
@Injectable()
export class Bot47PaymentQuery extends PaymentStatusQuery {
  private readonly log = new Logger('Bot47PaymentQuery');
  constructor(private readonly prisma: PrismaService, private readonly payment: PaymentService) { super(); }

  async queryReadOnly(paymentRecordId: string): Promise<RemotePayState> {
    const rec = await this.prisma.paymentRecord.findUnique({ where: { id: paymentRecordId } });
    if (!rec) return 'UNKNOWN';
    const st = String(rec.status || '').toUpperCase();
    if (['SUCCESS', 'PAID', 'SUCCEEDED'].includes(st)) return 'PAID';
    if (['FAILED', 'CLOSED', 'CANCELLED'].includes(st)) return 'NOT_PAID';
    try {
      return await this.payment.confirmRemotePayment(rec.orderId);
    } catch (e: any) {
      this.log.warn(`queryReadOnly failed: ${String(e?.message || e).slice(0, 160)}`);
      return 'UNKNOWN';
    }
  }
}
