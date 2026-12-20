import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { parseJson, toJson } from '../../common/utils/json';
import { CreateServiceDto, QueryServiceDto, UpdateServiceDto } from './dto/service.dto';
import { ReorderDto } from '../../common/dto/reorder.dto';
import { assertOrderSnapshot, orderRevision } from '../../common/utils/order';
import { absoluteMediaUrl, absoluteMediaList, absoluteGallery, withAbsoluteFeatureImage } from '../../common/utils/media-url';
import { DeliveryItemsService } from '../delivery-items/delivery-items.service';
import { displayMeta, normalizeGallery } from '../../common/utils/image-display';

@Injectable()
export class ServicesService {
  constructor(private prisma: PrismaService, private readonly deliveryItemsSvc: DeliveryItemsService) {}

  /** 买家端列表：只出在售 */
  async listPublic(q: QueryServiceDto) {
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(50, Number(q.pageSize) || 20);

    const where: any = { status: 'ON_SALE', category: { status: 'ON' } };
    if (q.categoryId) where.categoryId = q.categoryId;
    if (q.keyword) {
      where.OR = [
        { title: { contains: q.keyword } },
        { subtitle: { contains: q.keyword } },
        { summary: { contains: q.keyword } },
        { tags: { contains: q.keyword } },
      ];
    }

    const orderBy = this.buildOrder(q.sort);

    const [list, total] = await Promise.all([
      this.prisma.service.findMany({
        where,
        orderBy,
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { category: { select: { id: true, name: true } } },
      }),
      this.prisma.service.count({ where }),
    ]);

    return {
      list: list.map((s) => this.toListItem(s)),
      total,
      page,
      pageSize,
    };
  }

  /** 买家端详情 */
  async detailPublic(id: string) {
    const s = await this.prisma.service.findUnique({
      where: { id },
      include: { category: { select: { id: true, name: true } } },
    });
    if (!s || s.status !== 'ON_SALE' || !await this.prisma.category.findFirst({ where: { id: s.categoryId, status: 'ON' } })) {
      throw new NotFoundException('该服务已下架');
    }
    return this.toDetail(s);
  }

  async related(id: string) {
    const s = await this.prisma.service.findUnique({ where: { id } });
    if (!s) return [];
    const list = await this.prisma.service.findMany({
      where: { categoryId: s.categoryId, category: { status: 'ON' }, status: 'ON_SALE', id: { not: id } },
      orderBy: { sales: 'desc' },
      take: 4,
    });
    return list.map((x) => this.toListItem(x));
  }

  // ---------------------------------------------------------------- 后台

  async listAdmin(q: QueryServiceDto) {
    const page = Math.max(1, Number(q.page) || 1);
    const pageSize = Math.min(100, Number(q.pageSize) || 20);
    const where: any = {};
    if (q.categoryId) where.categoryId = q.categoryId;
    if (q.status) where.status = q.status;
    if (q.keyword) {
      where.OR = [{ title: { contains: q.keyword } }, { subtitle: { contains: q.keyword } }];
    }

    const [list, total] = await Promise.all([
      this.prisma.service.findMany({
        where,
        orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { category: { select: { id: true, name: true } } },
      }),
      this.prisma.service.count({ where }),
    ]);

    // BOT-49: parse JSON columns in the list payload. Raw strings made DeliveryItemsEditor crash on mobile edit.
    return {
      list: list.map((s) => this.toDetailAdmin({ ...s, category: s.category })),
      total,
      page,
      pageSize,
    };
  }

  async detailAdmin(id: string) {
    const s = await this.prisma.service.findUnique({
      where: { id },
      include: { category: { select: { id: true, name: true } } },
    });
    if (!s) throw new NotFoundException('服务不存在');
    if (id === 'ai-career-ppt') {
      const read = async (price: number) => (await this.prisma.setting.findUnique({ where: { key: 'pay.ppt.goods.' + price } }))?.value || '';
      return { ...this.toDetailAdmin(s), pptProductId: await read(s.price), pptRevisionId: await read(s.revisionPrice) };
    }
    return this.toDetailAdmin(s);
  }

  async create(dto: CreateServiceDto) {
    const data = await this.toData(dto);
    const s = await this.prisma.service.create({ data: { ...data, ...(dto.displaySales !== undefined ? { salesOffset: dto.displaySales } : {}) } as any });
    return this.toDetailAdmin(s);
  }

  async update(id: string, dto: UpdateServiceDto) {
    const data = await this.toData(dto);
    if (id === 'ai-career-ppt' && (data.deliveryType !== 'AI_REPORT' || data.price < 100 || data.revisionPrice < 100)) {
      throw new BadRequestException('职业规划 PPT 需保留 AI 交付，售价和额外修改费均不能低于 1 元');
    }
    const s = await this.prisma.$transaction(async tx => {
      const current = await tx.service.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('服务不存在');
      if (id === 'ai-career-ppt') {
        if (data.price === data.revisionPrice && dto.pptProductId && dto.pptRevisionId && dto.pptProductId !== dto.pptRevisionId)
          throw new BadRequestException('相同价格请使用同一个微信道具');
        for (const [price, value] of [[data.price, dto.pptProductId], [data.revisionPrice, dto.pptRevisionId]] as const) {
          if (!value) continue;
          const key = 'pay.ppt.goods.' + price;
          const other = await tx.setting.findFirst({ where: { key: { startsWith: 'pay.ppt.goods.', not: key }, value } });
          if (other) throw new BadRequestException('该道具已对应其他价格，请使用与新售价一致的已发布道具');
          await tx.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
        }
      }
      return tx.service.update({
        where: { id },
        data: { ...data, salesOffset: dto.displaySales !== undefined ? dto.displaySales - current.sales : data.salesOffset ?? current.salesOffset } as any,
        include: { category: { select: { id: true, name: true } } },
      });
    });
    return this.toDetailAdmin(s);
  }

  async setStatus(id: string, status: 'ON_SALE' | 'OFF_SHELF') {
    await this.ensure(id);
    return this.prisma.service.update({ where: { id }, data: { status } });
  }

  async remove(id: string) {
    await this.ensure(id);
    const used = await this.prisma.order.count({ where: { serviceId: id } });
    const reports = await this.prisma.reportProject.count({ where: { serviceId: id } });
    if (used > 0 || reports > 0) {
      // 有历史订单时不物理删除，避免订单快照断链
      return this.prisma.service.update({ where: { id }, data: { status: 'OFF_SHELF' } });
    }
    await this.prisma.service.delete({ where: { id } });
    return { id };
  }

  // ---------------------------------------------------------------- mappers

  async sortList() {
    const items = await this.prisma.service.findMany({ orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }], select: { id: true, title: true, cover: true, status: true, sort: true, updatedAt: true, category: { select: { name: true } } } });
    return { items, revision: orderRevision(items) };
  }

  async reorder(dto: ReorderDto) {
    await this.prisma.$transaction(async tx => {
      const rows = await tx.service.findMany({ orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }], select: { id: true, sort: true, updatedAt: true } });
      assertOrderSnapshot(rows, dto.ids, dto.revision);
      for (const [sort, id] of dto.ids.entries()) await tx.service.update({ where: { id }, data: { sort } });
    });
    return this.sortList();
  }

  private buildOrder(sort?: string) {
    switch (sort) {
      case 'price_asc':
        return [{ price: 'asc' as const }];
      case 'price_desc':
        return [{ price: 'desc' as const }];
      case 'new':
        return [{ createdAt: 'desc' as const }];
      case 'hot':
      default:
        return [{ sort: 'asc' as const }, { createdAt: 'asc' as const }, { id: 'asc' as const }];
    }
  }

  private toListItem(s: any) {
    return {
      id: s.id,
      categoryId: s.categoryId,
      categoryName: s.category?.name ?? '',
      title: s.title,
      subtitle: s.subtitle,
      cover: absoluteMediaUrl(s.cover),
      coverDisplay: displayMeta(normalizeGallery(parseJson(s.gallery, s.cover ? [s.cover] : []))[0]),
      price: s.price,
      originalPrice: s.originalPrice,
      unit: s.unit,
      tags: parseJson<string[]>(s.tags, []),
      duration: s.duration,
      salesReal: s.sales ?? 0,
      salesOffset: s.salesOffset ?? 0,
      // 买家端与列表统一看这个：真实销量 + 管理员设置的显示偏移
      sales: Math.max(0, (s.sales ?? 0) + (s.salesOffset ?? 0)),
      deliveryType: s.deliveryType,
      revisionPrice: s.revisionPrice,
    };
  }

  private toDetail(s: any) {
    return {
      ...this.toListItem(s),
      banner: absoluteMediaUrl(s.banner),
      summary: s.summary,
      features: withAbsoluteFeatureImage(parseJson(s.features, [])),
      gallery: absoluteGallery(parseJson(s.gallery, [])),
      caseStudies: withAbsoluteFeatureImage(parseJson(s.caseStudies, [])),
      faqs: parseJson(s.faqs, []),
      deliveryNote: s.deliveryNote,
      stock: s.stock,
      status: s.status,
    };
  }

  private toDetailAdmin(s: any) {
    // BOT-50: parseJson 可能得到非数组（历史 bug 把 Promise 存成了 "{}"），必须兜底成数组，否则保存后整页 500。
    const parsedItems = parseJson(s.deliveryItems, []);
    const items = Array.isArray(parsedItems) ? parsedItems : [];
    const parsedTemplate = parseJson(s.deliveryTemplate, []);
    return {
      ...this.toDetail(s),
      deliveryTemplate: Array.isArray(parsedTemplate) ? parsedTemplate : [],
      deliveryItems: items.map((it: any) => ({
        ...it,
        previewUrl: it.assetId ? this.deliveryItemsSvc.signAssetPreview(it.assetId, process.env.PUBLIC_BASE_URL || 'http://127.0.0.1:3000') : undefined,
      })),
      sort: s.sort,
      salesReal: s.sales ?? 0,
      salesOffset: s.salesOffset ?? 0,
      sales: Math.max(0, (s.sales ?? 0) + (s.salesOffset ?? 0)),
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    };
  }

  private async toData(dto: CreateServiceDto) {
    const gallery = normalizeGallery(dto.gallery ?? []);
    const cover = (dto.cover ?? '').trim() || gallery[0]?.url || '';
    // BOT-50 根因修复：validateProductItems 是 async，旧代码没 await，toJson(Promise) 变成 "{}"，
    // 保存后 toDetailAdmin 对对象调 .map 崩溃，前端只看到「服务器开小差了」。
    const deliveryItems = await this.deliveryItemsSvc.validateProductItems(dto.deliveryItems ?? []);
    const salesOffset = dto.salesOffset === undefined ? undefined : Math.max(0, Math.floor(Number(dto.salesOffset) || 0));
    return {
      categoryId: dto.categoryId,
      title: dto.title,
      subtitle: dto.subtitle ?? '',
      cover,
      banner: dto.banner ?? '',
      price: dto.price,
      originalPrice: dto.originalPrice ?? 0,
      unit: dto.unit ?? '次',
      tags: toJson(dto.tags ?? []),
      summary: dto.summary ?? '',
      features: toJson(dto.features ?? []),
      gallery: toJson(gallery),
      caseStudies: toJson(dto.caseStudies ?? []),
      faqs: toJson(dto.faqs ?? []),
      deliveryType: dto.deliveryType ?? 'MANUAL',
      revisionPrice: dto.revisionPrice ?? 200,
      deliveryTemplate: toJson(dto.deliveryTemplate ?? []),
      deliveryItems: toJson(deliveryItems),
      deliveryNote: dto.deliveryNote ?? '',
      duration: dto.duration ?? '1-3 个工作日',
      stock: dto.stock ?? -1,
      sort: dto.sort ?? 99,
      salesOffset,
      status: dto.status ?? 'ON_SALE',
    };
  }

  private async ensure(id: string) {
    const s = await this.prisma.service.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('服务不存在');
    return s;
  }
}


