import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentService } from '../payment/payment.service';
import { DeliveryService } from '../delivery/delivery.service';
import { generateOrderNo } from '../../common/utils/order-no';
import { CreateOrderDto, QueryOrderDto } from './dto/order.dto';
import { parseJson } from '../../common/utils/json';
import { absoluteMediaUrl } from '../../common/utils/media-url';
import { ORDER_TIMEOUT_MINUTES, USER_CANCEL_REASON, buyerTimeView } from './order-lifecycle';
import { OrderLifecycleService } from './order-lifecycle.service';

const STATUS_LABEL: Record<string, string> = {
  PENDING: '待支付',
  PAID: '待交付',
  DELIVERED: '已交付',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  REFUNDED: '已退款',
};
void parseJson;

@Injectable()
export class OrdersService {
  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private payment: PaymentService,
    private delivery: DeliveryService,
    private lifecycle: OrderLifecycleService,
  ) {}

  /** 下单：只锁价锁快照，不扣库存（虚拟商品不限量） */
  async create(userId: string, dto: CreateOrderDto) {
    const service = await this.prisma.service.findUnique({ where: { id: dto.serviceId } });
    if (!service || service.status !== 'ON_SALE') {
      throw new NotFoundException('该服务已下架');
    }
    if (service.deliveryType === 'AI_REPORT') {
      throw new BadRequestException('请先在 AI 报告制作页提交要求，生成预览后再付款');
    }

    const quantity = Math.max(1, dto.quantity || 1);
    if (service.stock >= 0 && service.stock < quantity) {
      throw new BadRequestException('库存不足');
    }

    // 复用 60 分钟内的同款待支付订单，避免反复进入支付页刷出一堆废单
    const windowStart = new Date(Date.now() - ORDER_TIMEOUT_MINUTES * 60_000 + 60_000); // 至少留 1 分钟支付时间
    const reusable = await this.prisma.order.findFirst({
      where: { userId, serviceId: service.id, quantity, status: 'PENDING', deletedByUser: false, createdAt: { gt: windowStart } },
      orderBy: { createdAt: 'desc' },
    });
    if (reusable) return this.toView(reusable);

    const createdAt = new Date();
    const expireAt = new Date(createdAt.getTime() + ORDER_TIMEOUT_MINUTES * 60_000);

    const order = await this.prisma.order.create({
      data: {
        orderNo: generateOrderNo(),
        userId,
        serviceId: service.id,
        serviceTitle: service.title,
        serviceCover: absoluteMediaUrl(service.cover),
        price: service.price,
        quantity,
        amount: service.price * quantity,
        deliveryType: service.deliveryType,
        remark: dto.remark || '',
        contact: dto.contact || '',
        createdAt,
        expireAt,
      },
    });

    return this.toView(order);
  }

  async list(userId: string, q: QueryOrderDto) {
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(50, Number(q.pageSize) || 10);
    await this.lifecycle.expireOnReadForUser(userId).catch(() => undefined);
    const where: any = { userId, deletedByUser: false };
    if (q.status && q.status !== 'ALL') where.status = q.status;

    const [list, total, counts] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { delivery: { select: { id: true, viewedAt: true } } },
      }),
      this.prisma.order.count({ where }),
      this.statusCounts(userId),
    ]);

    return {
      list: list.map((o) =>
        this.toView(o, { hasDelivery: Boolean(o.delivery), viewed: Boolean(o.delivery?.viewedAt) }),
      ),
      total,
      page,
      pageSize,
      counts,
      serverNow: new Date().toISOString(),
    };
  }

  async detail(userId: string, id: string) {
    const owned = await this.prisma.order.findUnique({ where: { id }, select: { userId: true, deletedByUser: true } });
    if (!owned || owned.userId !== userId || owned.deletedByUser) throw new NotFoundException('订单不存在');
    await this.lifecycle.expireOnReadForUser(userId, id).catch(() => undefined);
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { delivery: true, payments: { where: { status: { not: 'PAID_AFTER_CANCEL' } }, orderBy: { createdAt: 'desc' }, take: 1 } },
    });
    if (!order) throw new NotFoundException('订单不存在');

    const service = await this.prisma.service.findUnique({
      where: { id: order.serviceId },
      select: { id: true, title: true, cover: true, duration: true, deliveryNote: true },
    });

    const report = await this.prisma.reportVersion.findUnique({ where: { orderId: order.id }, select: { projectId: true, number: true } });
    return {
      ...this.toView(order, { hasDelivery: Boolean(order.delivery) }),
      reportProjectId: report?.projectId,
      service,
      payment: order.payments[0]
        ? {
            method: order.payments[0].provider,
            tradeNo: order.payments[0].tradeNo,
            paidAt: order.payments[0].createdAt,
          }
        : null,
    };
  }

  async cancel(userId: string, id: string) {
    const order = await this.prisma.order.findUnique({ where: { id } });
    if (!order || order.userId !== userId || order.deletedByUser) throw new NotFoundException('订单不存在');
    if (order.status === 'CANCELLED') return { id, status: 'CANCELLED' };
    if (order.status !== 'PENDING') throw new BadRequestException('仅待支付订单可取消');
    const res = await this.prisma.order.updateMany({
      where: { id, userId, status: 'PENDING', paidAt: null },
      data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: USER_CANCEL_REASON },
    });
    if (res.count !== 1) throw new BadRequestException('订单状态已变化，请刷新后查看');
    await this.prisma.paymentRecord.updateMany({ where: { orderId: id, status: 'PENDING' }, data: { status: 'CLOSED' } }).catch(() => undefined);
    return { id, status: 'CANCELLED' };
  }

  /** 买家删除自己的已取消/已超时订单（软删除，后台仍可见）。 */
  async removeByUser(userId: string, id: string) {
    return this.lifecycle.softDeleteByUser(userId, id);
  }

  async pay(userId: string, id: string, method: 'wechat' | 'alipay' | 'balance' | 'virtual', miniCode?: string, client?: 'weapp' | 'h5') {
    return this.payment.pay(id, userId, method, miniCode, client);
  }

  async paymentStatus(userId: string, id: string) {
    return this.payment.virtualPaymentStatus(id, userId);
  }

  async getDelivery(userId: string, id: string) {
    return this.delivery.getForUser(id, userId);
  }

  async confirm(userId: string, id: string) {
    const order = await this.prisma.order.findUnique({ where: { id } });
    if (!order || order.userId !== userId) throw new NotFoundException('订单不存在');
    if (order.status !== 'DELIVERED') throw new BadRequestException('订单尚未交付');

    return this.prisma.order.update({
      where: { id },
      data: { status: 'COMPLETED', completedAt: new Date() },
      select: { id: true, status: true },
    });
  }

  // ---------------------------------------------------------------- helpers

  private async statusCounts(userId: string) {
    const rows = await this.prisma.order.groupBy({
      by: ['status'],
      where: { userId, deletedByUser: false },
      _count: { _all: true },
    });
    const counts: Record<string, number> = { ALL: 0 };
    for (const r of rows) {
      counts[r.status] = r._count._all;
      counts.ALL += r._count._all;
    }
    return counts;
  }

  private toView(o: any, extra: { hasDelivery?: boolean; viewed?: boolean } = {}) {
    const time = buyerTimeView(o);
    return {
      id: o.id,
      orderNo: o.orderNo,
      serviceId: o.serviceId,
      serviceTitle: o.serviceTitle,
      serviceCover: absoluteMediaUrl(o.serviceCover),
      price: o.price,
      quantity: o.quantity,
      amount: o.amount,
      status: o.status,
      statusLabel: time.timedOut ? '已超时' : STATUS_LABEL[o.status] || o.status,
      cancelReason: o.cancelReason || '',
      deliveryType: o.deliveryType,
      payMethod: o.payMethod,
      remark: o.remark,
      contact: o.contact,
      createdAt: o.createdAt,
      paidAt: o.paidAt,
      expireAt: time.timeoutAt,
      ...time,
      hasDelivery: extra.hasDelivery ?? false,
      viewed: extra.viewed ?? false,
    };
  }
}
