import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { DeliveryService } from '../delivery/delivery.service';
import { DeliveryItemsService } from '../delivery-items/delivery-items.service';
import { MockProvider } from './providers/mock.provider';
import { WxPayProvider, isMiniOpenid } from './providers/wxpay.provider';
import { WechatService } from '../auth/wechat.service';
import { AlipayProvider } from './providers/alipay.provider';
import { PaymentProvider } from './providers/payment-provider.interface';
import { VirtualPayProvider, VirtualAttempt } from './providers/virtualpay.provider';
import { RemoteState, combineRemote, isOverdue, paymentArrivalAction, timeoutAt } from '../orders/order-lifecycle';

@Injectable()
export class PaymentService implements OnModuleInit, OnModuleDestroy {
  private get live() { return this.config.get('ENABLE_LIVE_PAYMENT') === 'true'; }
  private readonly logger = new Logger(PaymentService.name);
  private reconcileTimer?: NodeJS.Timeout;
  private reconcileRunning = false;
  private virtualLocks = new Set<string>();
  private virtualChecks = new Map<string, { checkedAt: number; work?: Promise<void> }>();

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private delivery: DeliveryService,
    private mock: MockProvider,
    private wxpay: WxPayProvider,
    private alipay: AlipayProvider,
    private wechatAuth: WechatService,
    private deliveryItems: DeliveryItemsService,
    private virtualpay: VirtualPayProvider,
  ) {}

  /**
   * JSAPI 必须用当前小程序会话的真实 openid。
   * - 带 miniCode：服务端兑换真实 openid；账号当前是 email_/web_ 等占位标识时顺带绑定（不覆盖管理员，冲突则仅本次使用）。
   * - 不带 miniCode：只接受账号上已有的真实 openid，否则明确提示，绝不把占位值发给微信。
   */
  private async resolveMiniOpenid(user: { id: string; role: string; openid: string }, miniCode?: string): Promise<string> {
    if (miniCode) {
      const openid = await this.wechatAuth.mini(miniCode);
      if (!isMiniOpenid(openid)) throw new BadRequestException('微信授权返回异常，请退出小程序重新进入后重试');
      if (user.openid !== openid && !isMiniOpenid(user.openid) && user.role !== 'ADMIN') {
        try {
          const bound = await this.prisma.user.updateMany({ where: { id: user.id, openid: user.openid }, data: { openid } });
          if (bound.count === 1) this.logger.log(`已为用户 ${user.id.slice(0, 4)}*** 绑定小程序 openid ${openid.slice(0, 4)}***${openid.slice(-4)}`);
        } catch (error: any) {
          if (error?.code !== 'P2002') throw error;
          this.logger.warn(`小程序 openid ${openid.slice(0, 4)}***${openid.slice(-4)} 已属于其他账号，本次仅用于支付，不绑定`);
        }
      }
      return openid;
    }
    if (isMiniOpenid(user.openid)) return user.openid;
    throw new BadRequestException('请在微信小程序内重新进入后再支付（需要微信授权）');
  }

  onModuleInit() {
    if (!this.live) return;
    if (this.config.get<string>('NODE_ENV') !== 'production' || process.env.BOT48_DISABLE_TIMERS === '1') return;
    // 支付宝异步通知偶尔丢失/被拒时，每分钟主动查单补单（只查最近 3 小时内发起过支付宝支付、仍待付款的订单）
    this.reconcileTimer = setInterval(() => { void this.reconcilePendingAlipay(); void this.reconcilePendingVirtual(); }, 60000);
    this.reconcileTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.reconcileTimer) clearInterval(this.reconcileTimer);
  }

  private provider(method: 'wechat' | 'alipay'): PaymentProvider {
    const name = (this.config.get<string>('PAY_PROVIDER') || 'mock').toLowerCase();
    const production = this.config.get<string>('NODE_ENV') === 'production';
    // 开发环境 PAY_PROVIDER=mock 时仍走 mock，方便本地联调；不破坏现有 mock / 支付宝
    if (name === 'mock' && !production) return this.mock;
    if (method === 'alipay') return this.alipay;
    // 微信与支付宝一致：非 mock 时按凭据启用，不再要求 PAY_PROVIDER=wxpay
    if (method === 'wechat') return this.wxpay;
    throw new BadRequestException('该支付方式尚未在服务器开通');
  }

  private async pptProduct(serviceId?: string, price?: number) {
    if (serviceId !== 'ai-career-ppt' || !Number.isSafeInteger(price)) return undefined;
    return (await this.prisma.setting.findUnique({ where: { key: 'pay.ppt.goods.' + price } }))?.value;
  }

  async methods(client?: string, serviceId?: string, orderId?: string) {
    if (!this.live) return { virtual: false, wechat: false, alipay: false, balance: false, virtualReason: '支付未启用', wechatReason: '支付未启用', alipayReason: '支付未启用' };
    if (client === 'weapp') {
      const product = serviceId ? await this.prisma.service.findUnique({ where: { id: serviceId }, select: { price: true } }) : null;
      // 仅查询公开支付配置，不返回订单信息；实际付款仍在用户鉴权后检查所有权。
      const order = orderId ? await this.prisma.order.findUnique({ where: { id: orderId }, select: { serviceId: true, price: true } }) : null;
      const setting = await this.prisma.setting.findUnique({ where: { key: 'pay.virtual' } });
      const status = setting?.value === '0' ? { available: false, reason: '小程序虚拟支付暂未开放' }
        : this.virtualpay.readiness(order?.serviceId || serviceId, order?.price ?? product?.price, await this.pptProduct(order?.serviceId || serviceId, order?.price ?? product?.price));
      return { virtual: status.available, wechat: false, alipay: false, balance: false, virtualReason: status.reason };
    }
    const alipaySetting = await this.prisma.setting.findUnique({ where: { key: 'pay.alipay' } });
    const wechatSetting = await this.prisma.setting.findUnique({ where: { key: 'pay.wechat' } });
    const alipayStatus = alipaySetting?.value === '0'
      ? { available: false, reason: '支付宝支付暂未开放' }
      : await this.alipay.readiness();
    const wechatStatus = wechatSetting?.value === '0'
      ? { available: false, reason: '微信支付暂未开放' }
      : await this.wxpay.readiness();
    return {
      alipay: alipayStatus.available,
      wechat: wechatStatus.available,
      balance: true,
      wechatReason: wechatStatus.reason,
      alipayReason: alipayStatus.reason,
    };
  }

  /** 发起支付：成功则更新订单、累加销量、触发交付 */
  async pay(orderId: string, userId: string, method: 'wechat' | 'alipay' | 'balance' | 'virtual', miniCode?: string, client?: 'weapp' | 'h5') {
    if (!this.live) throw new BadRequestException('支付未启用');
    if (method !== 'virtual' && (client === 'weapp' || miniCode)) {
      throw new BadRequestException('小程序内购买虚拟商品请使用官方虚拟支付');
    }
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { user: true },
    });
    if (!order || order.userId !== userId) throw new NotFoundException('订单不存在');
    if (order.status === 'CANCELLED') throw new BadRequestException((order as any).cancelReason === 'TIMEOUT' ? '订单已超时，请重新下单' : '订单已取消，请重新下单');
    if (order.status !== 'PENDING') throw new BadRequestException('该订单无需支付');
    // BOT-48: 超过 60 分钟不再发起支付；状态由定时任务查单后处理（不在这里盲目取消）
    if (isOverdue(order)) throw new BadRequestException('订单已超时，请重新下单');
    if (order.deliveryType === 'AI_REPORT') {
      const version = await this.prisma.reportVersion.findUnique({ where: { orderId }, include: { project: { include: { versions: { where: { number: 1 }, include: { order: true } } } } } });
      if (!version || version.kind === 'INITIAL' && version.status !== 'READY'
        || version.kind === 'PAID' && version.status !== 'WAITING_PAYMENT'
        || version.kind === 'FREE') throw new BadRequestException('报告订单状态已变化，请返回报告页确认');
      if (version.kind === 'PAID' && !['PAID', 'DELIVERED', 'COMPLETED'].includes(version.project.versions[0]?.order?.status)) throw new BadRequestException('首次报告尚未付款');
    }
    if (method === 'virtual') return this.startVirtualPayment(order, miniCode);
    if (method === 'alipay') {
      const setting = await this.prisma.setting.findUnique({ where: { key: 'pay.alipay' } });
      if (setting?.value === '0') throw new BadRequestException('支付宝支付暂未开放');
    }
    if (method === 'wechat') {
      const setting = await this.prisma.setting.findUnique({ where: { key: 'pay.wechat' } });
      if (setting?.value === '0') throw new BadRequestException('微信支付暂未开放');
    }

    // 余额支付：先扣款，再走内部成功流程
    if (method === 'balance') {
      if (order.user.balance < order.amount) {
        throw new BadRequestException('余额不足，请选择其他支付方式');
      }
      const tradeNo = `BAL${Date.now()}`;
      await this.markPaid(order.id, method, tradeNo, { provider: 'balance' }, 'balance');
      return this.afterPaid(order.id);
    }

    if (method === 'alipay' && this.config.get<string>('NODE_ENV') === 'production' && !this.alipay.configured) {
      throw new BadRequestException('支付宝支付参数尚未配置，请先完成商户应用密钥配置');
    }
    if (method === 'wechat' && this.config.get<string>('NODE_ENV') === 'production' && !this.wxpay.configured) {
      throw new BadRequestException('微信支付参数尚未配置，请先完成商户证书与 APIv3 密钥配置');
    }
    const provider = this.provider(method);
    const payerOpenid = method === 'wechat' ? await this.resolveMiniOpenid(order.user, miniCode) : order.user.openid;
    const result = await provider.pay({
      orderNo: order.orderNo,
      amount: order.amount,
      description: order.serviceTitle,
      openid: payerOpenid,
      expireAt: timeoutAt(order.createdAt),
    });

    if (!result.paid) {
      // 需要前端调起微信支付，订单暂不置为已支付
      await this.prisma.paymentRecord.create({
        data: {
          orderId: order.id,
          provider: provider.name,
          amount: order.amount,
          status: 'PENDING',
          raw: JSON.stringify(result.raw ?? {}),
        },
      });
      return { paid: false, payParams: result.payParams, redirectUrl: result.redirectUrl, orderNo: order.orderNo };
    }

    await this.markPaid(order.id, method, result.tradeNo || '', result.raw, provider.name);
    return this.afterPaid(order.id);
  }

  /** 虚拟支付签名，不把前端支付结果当作收款凭证。 */
  private async startVirtualPayment(order: any, miniCode?: string) {
    if (!miniCode) throw new BadRequestException('请重新授权微信后发起虚拟支付');
    if (this.virtualLocks.has(order.id)) throw new BadRequestException('正在准备支付，请勿重复点击');
    this.virtualLocks.add(order.id);
    try {
      const setting = await this.prisma.setting.findUnique({ where: { key: 'pay.virtual' } });
      if (setting?.value === '0') throw new BadRequestException('小程序虚拟支付暂未开放');
      const pptProduct = await this.pptProduct(order.serviceId, order.price);
      const ready = this.virtualpay.readiness(order.serviceId, order.price, pptProduct);
      if (!ready.available) throw new BadRequestException(ready.reason);
      await this.reconcileVirtualOrder(order.id).catch(() => undefined);
      const latest = await this.prisma.order.findUnique({ where: { id: order.id } });
      if (latest && ['PAID', 'DELIVERED', 'COMPLETED'].includes(latest.status)) return { paid: true, order: { id: latest.id, status: latest.status } };
      if (!latest || latest.status !== 'PENDING' || isOverdue(latest)) throw new BadRequestException('订单状态已改变，请重新下单');
      const previous = await this.prisma.paymentRecord.findFirst({ where: { orderId: order.id, provider: 'wxvirtual' }, orderBy: { createdAt: 'desc' } });
      if (previous && Date.now() - previous.createdAt.getTime() < 10000) throw new BadRequestException('支付结果确认中，请稍后再试');
      const session = await this.wechatAuth.miniSession(miniCode);
      const prepared = this.virtualpay.prepare(latest, session, pptProduct);
      // 保存可信的金额、道具和付款人快照。绝不存 session_key、签名、AppKey 或 access_token。
      await this.prisma.paymentRecord.create({ data: {
        orderId: order.id, provider: 'wxvirtual', amount: order.amount, status: 'PENDING', raw: JSON.stringify(prepared.attempt),
      } });
      return { paid: false, virtualPayParams: prepared.virtualPayParams, orderNo: order.orderNo };
    } finally { this.virtualLocks.delete(order.id); }
  }

  async virtualPaymentStatus(orderId: string, userId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.userId !== userId || order.deletedByUser) throw new NotFoundException('订单不存在');
    const check = this.virtualChecks.get(orderId);
    if (check?.work) await check.work;
    else if (!check || Date.now() - check.checkedAt >= 2500) {
      const work = this.reconcileVirtualOrder(orderId).catch(() => undefined);
      this.virtualChecks.set(orderId, { checkedAt: Date.now(), work });
      try { await work; } finally {
        this.virtualChecks.set(orderId, { checkedAt: Date.now() });
        if (this.virtualChecks.size > 1000) this.virtualChecks.delete(this.virtualChecks.keys().next().value);
      }
    }
    const latest = await this.prisma.order.findUnique({ where: { id: orderId } });
    return { id: orderId, status: latest.status, paid: ['PAID', 'DELIVERED', 'COMPLETED'].includes(latest.status) };
  }

  private async reconcileVirtualOrder(orderId: string): Promise<RemoteState> {
    if (!this.live) return 'UNKNOWN';
    const records = await this.prisma.paymentRecord.findMany({ where: { orderId, provider: 'wxvirtual', status: { in: ['PENDING', 'CLOSED', 'CONFIRMED'] } }, orderBy: { createdAt: 'desc' } });
    if (!records.length) return 'NOT_PAID';
    const results: RemoteState[] = [];
    for (const record of records) {
      try {
        const attempt: VirtualAttempt = JSON.parse(record.raw);
        const order = await this.prisma.order.findUnique({ where: { id: orderId } });
        if (!order || record.amount !== order.amount || attempt.goodsPrice !== order.price || attempt.quantity !== order.quantity) throw new Error('支付流水与订单金额不匹配');
        const result = await this.virtualpay.query(attempt);
        if (result.state === 'REFUNDED') {
          const matching = await this.prisma.paymentRecord.findFirst({ where: { orderId, provider: 'wxvirtual', status: 'SUCCESS', tradeNo: result.tradeNo } });
          if (!matching) throw new Error('退款交易尚未与本地收款记录匹配，需人工核对');
          await this.prisma.$transaction(async tx => {
            const changed = await tx.order.updateMany({ where: { id: orderId, payMethod: 'virtual', status: { in: ['PAID', 'DELIVERED', 'COMPLETED'] } }, data: { status: 'REFUNDED' } });
            if (changed.count === 1) {
              await tx.service.update({ where: { id: order.serviceId }, data: { sales: { decrement: order.quantity } } });
              await tx.orderAudit.create({ data: { event: 'VIRTUAL_REFUND_CONFIRMED', detail: JSON.stringify({ orderNo: order.orderNo, tradeNo: result.tradeNo }) } });
            }
            await tx.paymentRecord.update({ where: { id: record.id }, data: { status: 'REFUND_CONFIRMED' } });
          });
          results.push('NOT_PAID');
          continue;
        }
        results.push(result.state);
        if (result.state !== 'PAID') continue;
        const action = paymentArrivalAction(order);
        if (action === 'mark-paid' || action === 'revive-timeout') {
          await this.markPaid(order.id, 'virtual', result.tradeNo, { source: 'xpay.query_order', outTradeNo: attempt.outTradeNo }, 'wxvirtual');
        } else if (['PAID', 'DELIVERED', 'COMPLETED', 'REFUNDED'].includes(order.status)) {
          const matching = await this.prisma.paymentRecord.findFirst({ where: { orderId, provider: 'wxvirtual', status: 'SUCCESS', tradeNo: result.tradeNo } });
          if (!matching) {
            await this.holdPaidAfterCancel(order, 'wxvirtual', result.tradeNo, result.amount);
            await this.prisma.paymentRecord.update({ where: { id: record.id }, data: { status: 'HELD' } });
            continue;
          }
        } else {
          await this.holdPaidAfterCancel(order, 'wxvirtual', result.tradeNo, result.amount);
          await this.prisma.paymentRecord.update({ where: { id: record.id }, data: { status: 'HELD' } });
          continue;
        }
        const beforeDelivery = await this.prisma.order.findUnique({ where: { id: orderId } });
        if (beforeDelivery?.status === 'PAID') await this.delivery.dispatch(order.id);
        // 确认实际履约后才通知微信发货，人工商品不能在刚付款时标记为已发货。
        const delivered = await this.prisma.order.findUnique({ where: { id: orderId } });
        if (delivered && ['DELIVERED', 'COMPLETED'].includes(delivered.status)) {
          if (record.status !== 'CONFIRMED' && result.status !== 4) await this.virtualpay.notifyDelivered(attempt);
          await this.prisma.paymentRecord.update({ where: { id: record.id }, data: { status: 'CONFIRMED' } });
        }
      } catch (error: any) {
        results.push('UNKNOWN');
        this.logger.warn(`Virtual payment reconciliation pending for ${orderId}: ${String(error?.message || 'query failed').slice(0, 140)}`);
      }
    }
    return combineRemote(results);
  }

  private virtualReconcileRunning = false;
  private virtualScanCursor = '';
  private cancelledScanCursor = '';
  private nextCancelledScan = 0;
  private async reconcilePendingVirtual() {
    if (this.virtualReconcileRunning || !this.virtualpay?.configured) return;
    this.virtualReconcileRunning = true;
    try {
      // 取消较久的订单仍复核迟到扣款，但不能让旧流水挤占待支付订单的批次。
      const cutoff = new Date(Date.now() - 3 * 3600_000);
      const page = (cancelled: boolean, cursor: string) => this.prisma.paymentRecord.findMany({
        where: {
          provider: 'wxvirtual', status: { in: ['PENDING', 'CLOSED', 'CONFIRMED'] },
          ...(cursor ? { id: { gt: cursor } } : {}),
          ...(cancelled
            ? { order: { status: 'CANCELLED' }, createdAt: { lt: cutoff } }
            : { OR: [{ order: { status: { not: 'CANCELLED' } } }, { createdAt: { gte: cutoff } }] }),
        },
        select: { orderId: true, id: true }, orderBy: { id: 'asc' }, take: 30,
      });
      const rows = await page(false, this.virtualScanCursor);
      this.virtualScanCursor = rows.length === 30 ? rows[rows.length - 1].id : '';
      if (Date.now() >= this.nextCancelledScan) {
        const old = await page(true, this.cancelledScanCursor);
        this.cancelledScanCursor = old.length === 30 ? old[old.length - 1].id : '';
        if (!this.cancelledScanCursor) this.nextCancelledScan = Date.now() + 3600_000;
        rows.push(...old);
      }
      for (const orderId of new Set(rows.map(row => row.orderId))) await this.reconcileVirtualOrder(orderId);
    } catch { this.logger.warn('虚拟支付补单暂未完成，将自动重试'); }
    finally { this.virtualReconcileRunning = false; }
  }

  /** 支付成功后的统一收口：写流水、置状态、加销量、触发交付。 */
  private async markPaid(orderId: string, method: string, tradeNo: string, raw: any, provider: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('订单不存在');

    // BOT-48: a verified payment may also revive an order that was cancelled ONLY because of the 60-minute timeout.
    let updated = false;
    for (let attempt = 0; attempt < 2 && !updated; attempt++) {
      const current = attempt === 0 ? order : await this.prisma.order.findUnique({ where: { id: orderId } });
      if (!current) break;
      const revive = method !== 'balance' && paymentArrivalAction(current as any) === 'revive-timeout';
      if (attempt === 1 && !revive) break;
      updated = await this.prisma.$transaction(async (tx) => {
        const changed = await tx.order.updateMany({
          where: revive ? { id: orderId, status: 'CANCELLED', cancelReason: 'TIMEOUT', paidAt: null } : { id: orderId, status: 'PENDING' },
          data: revive
            ? { status: 'PAID', payMethod: method, paidAt: new Date(), cancelReason: '', cancelledAt: null, deletedByUser: false }
            : { status: 'PAID', payMethod: method, paidAt: new Date() },
        });
        if (changed.count !== 1) return false;
        if (revive) await tx.orderAudit.create({ data: { event: 'LATE_PAYMENT_REVIVED', detail: JSON.stringify({ orderNo: current.orderNo, provider }) } });
        // Claiming the order, debiting funds and recording payment commit together.
        if (method === 'balance') {
          const debited = await tx.user.updateMany({
            where: { id: order.userId, balance: { gte: order.amount } },
            data: { balance: { decrement: order.amount } },
          });
          if (debited.count !== 1) throw new BadRequestException('余额不足，请选择其他支付方式');
        }
        await tx.paymentRecord.create({
          data: {
            orderId,
            provider,
            tradeNo,
            amount: order.amount,
            status: 'SUCCESS',
            raw: JSON.stringify(raw ?? {}),
          },
        }),
        await tx.service.update({
          where: { id: order.serviceId },
          data: { sales: { increment: order.quantity } },
        });
        return true;
      });
    }
    if (!updated) {
      const latest = await this.prisma.order.findUnique({ where: { id: orderId } });
      if (latest && ['PAID', 'DELIVERED', 'COMPLETED'].includes(latest.status) && latest.payMethod === method) return;
      throw new BadRequestException('订单状态已改变，支付结果需要人工核对');
    }
    // BOT-46: idempotent product delivery snapshot (failures must not roll back payment)
    try { await this.deliveryItems.snapshotForOrder(orderId); }
    catch (e: any) { this.logger.error(`delivery snapshot failed for ${orderId}: ${String(e?.message || e).slice(0, 200)}`); }
  }

  private async afterPaid(orderId: string) {
    // AUTO 商品立即发卡；MANUAL 留在 PAID 等人工
    await this.delivery.dispatch(orderId);
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { delivery: true },
    });
    this.logger.log(`订单 ${order.orderNo} 支付完成，状态=${order.status}`);
    return {
      paid: true,
      order: {
        id: order.id,
        orderNo: order.orderNo,
        status: order.status,
        amount: order.amount,
        paidAt: order.paidAt,
        delivered: Boolean(order.delivery),
      },
    };
  }

  /** 微信支付结果通知（APIv3，需平台公钥/证书验签 + 金额校验） */
  async handleNotify(headers: Record<string, any>, body: any, rawBody?: string | Buffer) {
    if (!this.live) throw new BadRequestException('支付未启用');
    const r = await this.wxpay.verifyNotify?.(headers, body, rawBody);
    if (!r?.success) return { code: 'FAIL', message: '验签失败' };

    const order = await this.prisma.order.findUnique({ where: { orderNo: r.orderNo } });
    if (!order) return { code: 'FAIL', message: '订单不存在' };
    if (typeof r.amount === 'number' && r.amount > 0 && order.amount !== r.amount) {
      this.logger.error(`Wxpay amount mismatch for order ${r.orderNo}`);
      return { code: 'FAIL', message: '金额不匹配' };
    }
    const action = paymentArrivalAction(order as any);
    if (action === 'mark-paid' || action === 'revive-timeout') {
      await this.markPaid(order.id, 'wechat', r.tradeNo, { event: 'TRANSACTION.SUCCESS', orderNo: r.orderNo, tradeNo: r.tradeNo, lateAfterTimeout: action === 'revive-timeout' }, 'wxpay');
      await this.delivery.dispatch(order.id);
    } else if (action === 'hold-for-refund' || action === 'reject') {
      await this.holdPaidAfterCancel(order as any, 'wxpay', r.tradeNo, r.amount || order.amount);
    } else if (order.status === 'PAID' && order.deliveryType === 'AUTO') {
      await this.delivery.dispatch(order.id);
    }
    return { code: 'SUCCESS', message: '成功' };
  }

  async handleAlipayNotify(body: Record<string, any>) {
    if (!this.live) throw new BadRequestException('支付未启用');
    const result = await this.alipay.verifyAlipayNotify(body);
    if (!result.verified) {
      this.logger.warn(`Alipay notify rejected: signature invalid (out_trade_no=${String(body?.out_trade_no || '').slice(0, 24)})`);
      return false;
    }
    this.logger.log(`Alipay notify received: order=${result.orderNo} status=${result.raw.trade_status || ''} amount=${result.amount} identityOk=${result.identityOk}`);
    if (!result.identityOk && result.orderNo) {
      // 验签已通过但 app_id/seller_id 与配置不一致：不直接信任通知，改为主动向支付宝查单确认
      this.logger.error(`Alipay notify identity mismatch for order ${result.orderNo} (appIdMatch=${result.appId === this.config.get('ALIPAY_APP_ID')}, sellerIdMatch=${result.sellerId === this.config.get('ALIPAY_SELLER_ID')}); reconciling via trade.query`);
      return this.reconcileAlipayOrder(result.orderNo).then(r => r !== 'error', () => false);
    }
    if (!result.success) return true;
    const order = await this.prisma.order.findUnique({ where: { orderNo: result.orderNo } });
    if (!order) return false;
    if (order.amount !== result.amount) {
      this.logger.error(`Alipay amount mismatch for order ${result.orderNo}`);
      return false;
    }
    if (order.status !== 'PENDING') {
      if (['PAID', 'DELIVERED', 'COMPLETED'].includes(order.status)) {
        if (order.status === 'PAID' && order.deliveryType === 'AUTO') {
        await this.delivery.dispatch(order.id);
        }
        return true;
      }
      if (paymentArrivalAction(order as any) === 'revive-timeout') {
        await this.markPaid(order.id, 'alipay', result.tradeNo, { ...result.raw, lateAfterTimeout: true }, 'alipay');
        await this.delivery.dispatch(order.id);
        return true;
      }
      await this.holdPaidAfterCancel(order as any, 'alipay', result.tradeNo, result.amount);
      return true;
    }
    await this.markPaid(order.id, 'alipay', result.tradeNo, result.raw, 'alipay');
    await this.delivery.dispatch(order.id);
    return true;
  }

  /**
   * 向支付宝查单并补单：仅当支付宝返回 TRADE_SUCCESS/TRADE_FINISHED 且金额、单号一致时，
   * 走与异步通知相同的 markPaid + dispatch。不发起任何支付/退款。
   */
  async reconcileAlipayOrder(orderNo: string): Promise<'paid' | 'unpaid' | 'skipped' | 'error'> {
    if (!this.live) return 'skipped';
    if (!orderNo || !this.alipay.configured) return 'skipped';
    const order = await this.prisma.order.findUnique({ where: { orderNo } });
    if (!order) return 'skipped';
    if (['PAID', 'DELIVERED', 'COMPLETED'].includes(order.status)) return 'paid';
    if (order.status !== 'PENDING') return 'skipped';
    const attempted = await this.prisma.paymentRecord.count({ where: { orderId: order.id, provider: 'alipay' } });
    if (!attempted) return 'skipped';
    try {
      const trade = await this.alipay.queryTrade(orderNo);
      if (!trade.found || !['TRADE_SUCCESS', 'TRADE_FINISHED'].includes(trade.status)) return 'unpaid';
      if (trade.outTradeNo !== orderNo || trade.amount !== order.amount || !trade.tradeNo) {
        this.logger.error(`Alipay reconcile mismatch for order ${orderNo}; manual review required`);
        return 'error';
      }
      await this.markPaid(order.id, 'alipay', trade.tradeNo, { source: 'trade.query', out_trade_no: orderNo, trade_no: trade.tradeNo, trade_status: trade.status, total_amount: (trade.amount / 100).toFixed(2) }, 'alipay');
      await this.delivery.dispatch(order.id);
      this.logger.log(`Alipay reconcile: order ${orderNo} marked paid via trade.query`);
      return 'paid';
    } catch (e: any) {
      this.logger.error(`Alipay reconcile failed for order ${orderNo}: ${String(e?.message || e).slice(0, 200)}`);
      return 'error';
    }
  }

  /**
   * BOT-48: read-only check with Alipay / WeChat for an order that had payment attempts.
   * PAID -> existing idempotent markPaid + delivery; anything unclear -> UNKNOWN (caller must not cancel).
   */
  async confirmRemotePayment(orderId: string): Promise<RemoteState> {
    if (!this.live) return 'UNKNOWN';
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) return 'UNKNOWN';
    if (['PAID', 'DELIVERED', 'COMPLETED'].includes(order.status)) return 'PAID';
    if (order.status !== 'PENDING') return 'NOT_PAID';
    const recs = await this.prisma.paymentRecord.findMany({ where: { orderId }, select: { provider: true } });
    const providers = [...new Set(recs.map(r => (r.provider === 'wechat' ? 'wxpay' : r.provider)))];
    const results: RemoteState[] = [];
    for (const p of providers) {
      try {
        if (p === 'alipay') {
          if (!this.alipay.configured) { results.push('UNKNOWN'); continue; }
          const t = await this.alipay.queryTrade(order.orderNo);
          if (!t.found || ['WAIT_BUYER_PAY', 'TRADE_CLOSED'].includes(t.status)) { results.push('NOT_PAID'); continue; }
          if (['TRADE_SUCCESS', 'TRADE_FINISHED'].includes(t.status) && t.outTradeNo === order.orderNo && t.amount === order.amount && t.tradeNo) {
            await this.markPaid(order.id, 'alipay', t.tradeNo, { source: 'trade.query', reason: 'bot48-timeout-check', out_trade_no: order.orderNo, trade_no: t.tradeNo, trade_status: t.status }, 'alipay');
            await this.delivery.dispatch(order.id);
            results.push('PAID');
            continue;
          }
          if (['TRADE_SUCCESS', 'TRADE_FINISHED'].includes(t.status)) this.logger.error(`Alipay query mismatch for order ${order.orderNo}; manual review required`);
          results.push('UNKNOWN');
        } else if (p === 'wxpay') {
          const q = await this.wxpay.queryOrder(order.orderNo);
          if (q.state === 'PAID') {
            if (q.amount !== order.amount) { this.logger.error(`Wxpay query amount mismatch for order ${order.orderNo}; manual review required`); results.push('UNKNOWN'); continue; }
            await this.markPaid(order.id, 'wechat', q.tradeNo, { source: 'transactions.query', reason: 'bot48-timeout-check', trade_state: q.tradeState }, 'wxpay');
            await this.delivery.dispatch(order.id);
          }
          results.push(q.state);
        } else if (p === 'wxvirtual') {
          results.push(await this.reconcileVirtualOrder(orderId));
        } else if (p === 'mock' || p === 'balance') {
          results.push('NOT_PAID'); // mock never moves money; balance pays synchronously
        } else {
          results.push('UNKNOWN');
        }
      } catch (e: any) {
        this.logger.warn(`payment query for ${order.orderNo} (${p}) failed: ${String(e?.message || e).slice(0, 160)}`);
        results.push('UNKNOWN');
      }
    }
    return combineRemote(results);
  }

  /** BOT-48 rule: a verified payment for a customer-cancelled order is NOT auto-revived; it is recorded for manual refund. */
  private async holdPaidAfterCancel(order: { id: string; orderNo: string; status: string; cancelReason?: string }, provider: string, tradeNo: string, amount: number) {
    const exists = await this.prisma.paymentRecord.findFirst({ where: { orderId: order.id, status: 'PAID_AFTER_CANCEL', tradeNo } });
    if (!exists) {
      await this.prisma.paymentRecord.create({ data: { orderId: order.id, provider, tradeNo, amount, status: 'PAID_AFTER_CANCEL',
        raw: JSON.stringify({ rule: 'BOT48_HOLD_FOR_MANUAL_REFUND', orderStatus: order.status, cancelReason: order.cancelReason || '' }) } });
      await this.prisma.orderAudit.create({ data: { event: 'PAID_AFTER_CANCEL', detail: JSON.stringify({ orderNo: order.orderNo, provider, orderStatus: order.status, cancelReason: order.cancelReason || '' }) } }).catch(() => undefined);
    }
    this.logger.error(`order ${order.orderNo} received a verified payment while ${order.status}/${order.cancelReason || '-'}; held for manual refund review`);
  }

  private async reconcilePendingAlipay() {
    if (this.reconcileRunning) return;
    this.reconcileRunning = true;
    try {
      const since = new Date(Date.now() - 3 * 3600 * 1000);
      const rows = await this.prisma.order.findMany({
        where: { status: 'PENDING', payments: { some: { provider: 'alipay', createdAt: { gte: since } } } },
        select: { orderNo: true },
        take: 20,
      });
      for (const row of rows) await this.reconcileAlipayOrder(row.orderNo);
    } catch (e: any) {
      this.logger.error(`Alipay reconcile scan failed: ${String(e?.message || e).slice(0, 200)}`);
    } finally {
      this.reconcileRunning = false;
    }
  }

  async alipayReturn(orderNo: string) {
    // 用户从支付宝回到商城时，先主动查单补单，避免因通知延迟而仍显示待付款
    if (orderNo) await this.reconcileAlipayOrder(orderNo).catch(() => undefined);
    const order = await this.prisma.order.findUnique({ where: { orderNo }, select: { id: true } });
    const site = new URL(this.config.get<string>('ALIPAY_SITE_URL') || 'http://127.0.0.1:3000');
    if (site.protocol !== 'https:') throw new BadRequestException('网站回跳必须使用 HTTPS');
    const orderPath = order
      ? `/#/pages/order-detail/index?id=${encodeURIComponent(order.id)}&paymentReturn=alipay`
      : '/#/pages/orders/index';
    const reportPath = '/#/pages/ai-report/index';
    const ordersPath = '/#/pages/orders/index';
    const destination = `${site.origin}${orderPath}`;
    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
    return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>支付结果</title></head><body><main><h1>支付结果</h1><p>正在返回订单页面…</p><nav><a href="${escapeHtml(destination)}">进入订单</a> · <a href="${escapeHtml(`${site.origin}${ordersPath}`)}">我的订单</a> · <a href="${escapeHtml(`${site.origin}${reportPath}`)}">打开 AI 报告页</a></nav></main><script>location.replace(${JSON.stringify(destination)});</script></body></html>`;
  }
}
