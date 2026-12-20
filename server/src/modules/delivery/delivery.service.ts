import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { parseJson } from '../../common/utils/json';
import { PPT_NOTICE, PPT_SERVICE } from '../reports/career-ppt';
import { REPORT_DOWNLOAD_NOTICE } from '../reports/report-copy';
import { ManualDeliverDto } from './dto/delivery.dto';

export interface DeliveryContent {
  type: string;
  title: string;
  items: { label: string; value: string }[];
  note: string;
}

@Injectable()
export class DeliveryService {
  constructor(private prisma: PrismaService) {}

  /**
   * 支付成功后自动分流：
   * - AUTO：从 deliveryTemplate 取一条（按该服务已发放单数轮转），写交付记录并置 DELIVERED
   * - MANUAL：不动，留在 PAID 等人工处理
   */
  async dispatch(orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('订单不存在');
    if (order.deliveryType === 'AI_REPORT') {
      if (!['PAID', 'DELIVERED', 'COMPLETED'].includes(order.status)) return null;
      const version = await this.prisma.reportVersion.findUnique({ where: { orderId } });
      if (!version || version.status !== 'READY') return null;
      const content = { title: order.serviceTitle, items: [], note: order.serviceId === PPT_SERVICE ? PPT_NOTICE : REPORT_DOWNLOAD_NOTICE, reportProjectId: version.projectId };
      await this.prisma.orderDelivery.upsert({ where: { orderId }, update: { type: 'AI_REPORT', content: JSON.stringify(content) }, create: { orderId, type: 'AI_REPORT', content: JSON.stringify(content) } });
      await this.prisma.order.updateMany({ where: { id: orderId, status: 'PAID' }, data: { status: 'DELIVERED' } });
      return content;
    }
    if (order.deliveryType !== 'AUTO') return null;

    const service = await this.prisma.service.findUnique({ where: { id: order.serviceId } });
    if (!service) return null;

    const template = parseJson<any[]>(service.deliveryTemplate, []);
    const deliveredSoFar = await this.prisma.order.count({
      where: {
        serviceId: order.serviceId,
        status: { in: ['DELIVERED', 'COMPLETED'] },
      },
    });

    const picked =
      template.length > 0
        ? template[deliveredSoFar % template.length]
        : {
            title: service.title,
            items: [{ label: '交付说明', value: '客服将在 24 小时内与您联系' }],
          };

    const content: DeliveryContent = {
      type: 'LINK',
      title: picked.title || service.title,
      items: picked.items || [],
      note: service.deliveryNote || '',
    };

    await this.prisma.orderDelivery.upsert({
      where: { orderId: order.id },
      update: { content: JSON.stringify(content), type: 'LINK', operator: 'SYSTEM' },
      create: {
        orderId: order.id,
        type: 'LINK',
        content: JSON.stringify(content),
        operator: 'SYSTEM',
      },
    });

    await this.prisma.order.update({ where: { id: order.id }, data: { status: 'DELIVERED' } });
    return content;
  }

  /** 后台人工交付（也可用于补发，覆盖原记录） */
  async manualDeliver(orderId: string, dto: ManualDeliverDto, operator = 'ADMIN') {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('订单不存在');
    if (!['PAID', 'DELIVERED', 'COMPLETED'].includes(order.status)) {
      throw new NotFoundException('该订单状态不可交付');
    }

    const content: DeliveryContent = {
      type: dto.type,
      title: dto.title || order.serviceTitle,
      items: dto.items || [],
      note: dto.note || '',
    };

    await this.prisma.orderDelivery.upsert({
      where: { orderId },
      update: { content: JSON.stringify(content), type: dto.type, operator, viewedAt: null },
      create: { orderId, type: dto.type, content: JSON.stringify(content), operator },
    });

    return this.prisma.order.update({ where: { id: orderId }, data: { status: 'DELIVERED' } });
  }

  /** 买家查看交付内容；记录首次查看时间 */
  async getForUser(orderId: string, userId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { delivery: true },
    });
    if (!order || order.userId !== userId) throw new NotFoundException('订单不存在');
    if (!['PAID', 'DELIVERED', 'COMPLETED'].includes(order.status)) throw new NotFoundException('请先完成付款');
    if (!order.delivery) throw new NotFoundException('暂未交付，请稍候');

    if (!order.delivery.viewedAt) {
      await this.prisma.orderDelivery.update({
        where: { id: order.delivery.id },
        data: { viewedAt: new Date() },
      });
    }

    return {
      type: order.delivery.type,
      content: parseJson<DeliveryContent>(order.delivery.content, {
        type: 'TEXT',
        title: order.serviceTitle,
        items: [],
        note: '',
      }),
      deliveredAt: order.delivery.createdAt,
      updatedAt: order.delivery.updatedAt,
    };
  }

  /** 后台：待人工交付队列 */
  async pendingList() {
    const orders = await this.prisma.order.findMany({
      where: { status: 'PAID', deliveryType: 'MANUAL' },
      orderBy: { paidAt: 'asc' },
      include: {
        user: { select: { nickname: true, phone: true } },
      },
    });
    return orders.map((o) => ({
      id: o.id,
      orderNo: o.orderNo,
      serviceTitle: o.serviceTitle,
      amount: o.amount,
      paidAt: o.paidAt,
      contact: o.contact,
      remark: o.remark,
      user: o.user,
    }));
  }
}
