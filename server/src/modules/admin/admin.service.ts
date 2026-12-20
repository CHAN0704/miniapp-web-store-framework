import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { VisitsService } from '../visits/visits.service';
import { PrismaService } from '../../prisma/prisma.service';
import { DeliveryService } from '../delivery/delivery.service';
import { parseJson } from '../../common/utils/json';
import { QueryOrderDto } from '../orders/dto/order.dto';
import { ManualDeliverDto } from '../delivery/dto/delivery.dto';
import { adminOrderWhere } from '../orders/order-lifecycle';

const PAID_STATUSES = ['PAID', 'DELIVERED', 'COMPLETED'];
const DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class AdminService {
  constructor(
    private prisma: PrismaService,
    private delivery: DeliveryService,
    private visits: VisitsService,
  ) {}

  /** 数据看板 */
  async stats() {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const weekAgo = new Date(todayStart.getTime() - 6 * DAY);

    const [todayOrders, todayPaid, pendingDelivery, totalUsers, totalServices, allPaid, weekOrders] =
      await Promise.all([
        this.prisma.order.count({ where: { createdAt: { gte: todayStart } } }),
        this.prisma.order.aggregate({
          where: { paidAt: { gte: todayStart } },
          _sum: { amount: true },
          _count: { _all: true },
        }),
        this.prisma.order.count({ where: { status: 'PAID', deliveryType: 'MANUAL' } }),
        this.prisma.user.count({ where: { role: 'USER' } }),
        this.prisma.service.count({ where: { status: 'ON_SALE' } }),
        this.prisma.order.aggregate({
          where: { status: { in: PAID_STATUSES } },
          _sum: { amount: true },
          _count: { _all: true },
        }),
        this.prisma.order.findMany({
          where: { status: { in: PAID_STATUSES }, paidAt: { gte: weekAgo } },
          select: { amount: true, paidAt: true },
        }),
      ]);

    // 近 7 天趋势（按天分组）
    const trend: { date: string; amount: number; count: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const start = new Date(todayStart.getTime() - i * DAY);
      const end = new Date(start.getTime() + DAY);
      const dayOrders = weekOrders.filter(
        (o) => o.paidAt && o.paidAt >= start && o.paidAt < end,
      );
      trend.push({
        date: `${start.getMonth() + 1}/${start.getDate()}`,
        amount: dayOrders.reduce((s, o) => s + o.amount, 0),
        count: dayOrders.length,
      });
    }

    const topServices = await this.prisma.service.findMany({
      orderBy: { sales: 'desc' },
      take: 5,
      select: { id: true, title: true, sales: true, price: true, cover: true },
    });

    return {
      visitors: await this.visits.stats(),
      todayOrders,
      todayPaidCount: todayPaid._count._all,
      todayRevenue: todayPaid._sum.amount || 0,
      pendingDelivery,
      totalUsers,
      totalServices,
      totalRevenue: allPaid._sum.amount || 0,
      totalPaidOrders: allPaid._count._all,
      trend,
      topServices,
    };
  }

  // ---------------------------------------------------------------- 订单

  async listOrders(q: QueryOrderDto) {
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(100, Number(q.pageSize) || 20);
    const where: any = {};
    Object.assign(where, adminOrderWhere(q.status)); // BOT-48: default hides CANCELLED / TIMEOUT / REFUNDED
    if (q.keyword) {
      where.OR = [
        { orderNo: { contains: q.keyword } },
        { serviceTitle: { contains: q.keyword } },
        { contact: { contains: q.keyword } },
      ];
    }

    const [list, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          user: { select: { id: true, nickname: true, avatar: true, phone: true } },
          delivery: { select: { id: true, type: true, operator: true, createdAt: true } },
        },
      }),
      this.prisma.order.count({ where }),
    ]);

    return { list, total, page, pageSize };
  }

  async orderDetail(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, nickname: true, avatar: true, phone: true } },
        delivery: true,
        payments: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!order) throw new NotFoundException('订单不存在');
    return {
      ...order,
      deliveryContent: order.delivery
        ? parseJson(order.delivery.content, {})
        : null,
    };
  }

  async deliver(id: string, dto: ManualDeliverDto, operator: string) {
    return this.delivery.manualDeliver(id, dto, operator);
  }

  async pendingDeliveries() {
    return this.delivery.pendingList();
  }

  async refund(id: string) {
    const order = await this.prisma.order.findUnique({ where: { id } });
    if (!order) throw new NotFoundException('订单不存在');
    if (!PAID_STATUSES.includes(order.status)) {
      throw new NotFoundException('该订单状态不可退款');
    }
    if (order.payMethod === 'virtual') {
      throw new BadRequestException('虚拟支付订单请在微信公众平台“虚拟支付 → 交易订单”办理真实退款；全额退款到账后系统自动查单同步。Apple 支付请由用户在 App Store 申请。');
    }
    // Mock 模式直接置退款；真实环境需调用支付平台退款接口
    await this.prisma.order.update({
      where: { id },
      data: { status: 'REFUNDED' },
    });
    await this.prisma.service.update({
      where: { id: order.serviceId },
      data: { sales: { decrement: order.quantity } },
    });
    return { id, status: 'REFUNDED' };
  }

  // ---------------------------------------------------------------- 设置

  async getSettings() {
    const rows = await this.prisma.setting.findMany();
    return Object.fromEntries(rows.filter(r => r.key !== 'report.upstreams.encrypted').map((r) => [r.key, r.value]));
  }

  async updateSettings(patch: Record<string, string>) {
    const keys = Object.keys(patch);
    if (keys.includes('report.upstreams.encrypted')) throw new BadRequestException('请通过 AI 上游设置修改主备服务');
    if (keys.includes('home.layout')) throw new BadRequestException('请通过首页装修保存组件配置');
    for (const key of keys) {
      const value = typeof patch[key] === 'string' ? patch[key] : JSON.stringify(patch[key]);
      await this.prisma.setting.upsert({
        where: { key },
        update: { value },
        create: { key, value },
      });
    }
    return this.getSettings();
  }
}
