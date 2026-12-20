import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { parseJson } from '../../common/utils/json';
import { absoluteMediaUrl } from '../../common/utils/media-url';
import { displayMeta, normalizeGallery } from '../../common/utils/image-display';
import { HomeLayoutDto } from './dto/home-layout.dto';
import { HOME_LAYOUT_KEY, readHomeLayout } from './home-layout';

@Injectable()
export class HomeService {
  constructor(private prisma: PrismaService) {}

  async getHome() {
    const [categories, hot, settings] = await Promise.all([
      this.prisma.category.findMany({
        where: { status: 'ON' },
        orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
        include: { _count: { select: { services: { where: { status: 'ON_SALE' } } } } },
      }),
      this.prisma.service.findMany({
        where: { status: 'ON_SALE', category: { status: 'ON' } },
        orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        take: 6,
      }),
      this.prisma.setting.findMany(),
    ]);

    const map = Object.fromEntries(settings.map((s) => [s.key, s.value]));
    const layout = readHomeLayout(map[HOME_LAYOUT_KEY], hot.map(s => s.id));
    const ids = [...new Set(layout.blocks.flatMap(b => [
      ...(b.products || []).map(p => p.id), ...(b.targetType === 'service' && b.targetId ? [b.targetId] : []),
    ]))];
    const products = await this.prisma.service.findMany({ where: { id: { in: ids }, status: 'ON_SALE', category: { status: 'ON' } } });
    const productMap = new Map(products.map(s => [s.id, { id: s.id, title: s.title, subtitle: s.subtitle, cover: absoluteMediaUrl(s.cover), coverDisplay: displayMeta(normalizeGallery(parseJson(s.gallery, s.cover ? [s.cover] : []))[0]), price: s.price, originalPrice: s.originalPrice, unit: s.unit, sales: Math.max(0, (s.sales ?? 0) + (s.salesOffset ?? 0)), tags: parseJson<string[]>(s.tags, []) }]));
    const categoryIds = new Set(categories.map(c => c.id));
    const blocks = layout.blocks.filter(b => b.enabled &&
      !(b.targetType === 'service' && !productMap.has(b.targetId || '')) &&
      !(b.targetType === 'category' && !categoryIds.has(b.targetId || ''))
    ).map(b => ({ ...b, products: (b.products || []).filter(p => p.enabled && productMap.has(p.id)).map(p => productMap.get(p.id)) }));

    return {
      layoutRevision: layout.revision,
      blocks,
      site: {
        name: map['site.name'] || '数字商店示例',
        slogan: map['site.slogan'] || '',
        subSlogan: map['site.subSlogan'] || '',
        notice: map['site.notice'] || '',
      },
      banners: parseJson(map['home.banners'], []),
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        subtitle: c.subtitle,
        icon: c.icon,
        cover: absoluteMediaUrl(c.cover),
        count: c._count.services,
      })),
      hot: hot.map((s) => ({
        id: s.id,
        title: s.title,
        subtitle: s.subtitle,
        cover: absoluteMediaUrl(s.cover),
        coverDisplay: displayMeta(normalizeGallery(parseJson(s.gallery, s.cover ? [s.cover] : []))[0]),
        price: s.price,
        originalPrice: s.originalPrice,
        unit: s.unit,
        sales: Math.max(0, (s.sales ?? 0) + (s.salesOffset ?? 0)),
        tags: parseJson<string[]>(s.tags, []),
      })),
      payMethods: {
        wechat: map['pay.wechat'] !== '0',
        alipay: map['pay.alipay'] !== '0',
        balance: map['pay.balance'] !== '0',
      },
    };
  }

  async getLayoutAdmin() {
    const [setting, defaults] = await Promise.all([
      this.prisma.setting.findUnique({ where: { key: HOME_LAYOUT_KEY } }),
      this.prisma.service.findMany({ where: { status: 'ON_SALE', category: { status: 'ON' } }, orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }], take: 6, select: { id: true } }),
    ]);
    return readHomeLayout(setting?.value, defaults.map(s => s.id));
  }

  async saveLayout(dto: HomeLayoutDto) {
    if (new Set(dto.blocks.map(b => b.id)).size !== dto.blocks.length) throw new BadRequestException('组件标识不能重复');
    for (const block of dto.blocks) {
      const ids = (block.products || []).map(p => p.id);
      if (new Set(ids).size !== ids.length) throw new BadRequestException('同一组件内不能重复添加商品');
      if (['service', 'category'].includes(block.targetType || '') && !block.targetId) throw new BadRequestException('请选择组件跳转目标');
    }
    return this.prisma.$transaction(async tx => {
      const row = await tx.setting.findUnique({ where: { key: HOME_LAYOUT_KEY } });
      const current = readHomeLayout(row?.value, []);
      if (dto.revision !== current.revision) throw new ConflictException('首页已被其他操作更新，请重新加载后编辑');
      const serviceIds = [...new Set(dto.blocks.flatMap(b => [...(b.products || []).map(p => p.id), ...(b.targetType === 'service' ? [b.targetId!] : [])]))];
      const categoryIds = [...new Set(dto.blocks.filter(b => b.targetType === 'category').map(b => b.targetId!))];
      if (await tx.service.count({ where: { id: { in: serviceIds } } }) !== serviceIds.length ||
          await tx.category.count({ where: { id: { in: categoryIds } } }) !== categoryIds.length) {
        throw new BadRequestException('部分商品或分类已删除，请移除失效的项目后保存');
      }
      const layout = { revision: randomUUID(), blocks: dto.blocks };
      const value = JSON.stringify(layout);
      await tx.setting.upsert({ where: { key: HOME_LAYOUT_KEY }, create: { key: HOME_LAYOUT_KEY, value }, update: { value } });
      return layout;
    });
  }

  /** 公开配置：客服信息等 */
  async publicSettings() {
    const rows = await this.prisma.setting.findMany();
    const map = Object.fromEntries(rows.map((s) => [s.key, s.value]));
    return {
      wechat: map['service.wechat'] || '',
      phone: map['service.phone'] || '',
      hours: map['service.hours'] || '',
      notice: map['site.notice'] || '',
      siteName: map['site.name'] || '数字商店示例',
    };
  }
}
