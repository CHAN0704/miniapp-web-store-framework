import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { absoluteMediaUrl } from '../../common/utils/media-url';
import { normalizeServiceIds } from './bot47-rules';

@Injectable()
export class FavoritesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string) {
    const rows = await this.prisma.favorite.findMany({
      where: { userId, service: { status: 'ON_SALE' } },
      orderBy: { createdAt: 'desc' }, take: 200,
      include: { service: { select: { id: true, title: true, price: true, cover: true, subtitle: true } } },
    });
    return rows.map(r => ({ serviceId: r.serviceId, createdAt: r.createdAt,
      service: { ...r.service, coverImage: absoluteMediaUrl(r.service.cover) } }));
  }

  async status(userId: string, rawIds: unknown) {
    const ids = normalizeServiceIds(rawIds);
    if (!ids.length) return { favorited: [] as string[] };
    const rows = await this.prisma.favorite.findMany({ where: { userId, serviceId: { in: ids } }, select: { serviceId: true } });
    return { favorited: rows.map(r => r.serviceId) };
  }

  /** Idempotent add. */
  async add(userId: string, serviceId: string) {
    const svc = await this.prisma.service.findFirst({ where: { id: serviceId }, select: { id: true } });
    if (!svc) throw new NotFoundException('服务不存在');
    await this.prisma.favorite.upsert({ where: { userId_serviceId: { userId, serviceId } }, create: { userId, serviceId }, update: {} });
    return { favorited: true };
  }

  /** Idempotent remove; only touches the caller's own rows. */
  async remove(userId: string, serviceId: string) {
    await this.prisma.favorite.deleteMany({ where: { userId, serviceId } });
    return { favorited: false };
  }
}
