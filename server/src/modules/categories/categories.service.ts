import { Injectable, NotFoundException } from '@nestjs/common';
import { absoluteMediaUrl } from '../../common/utils/media-url';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/category.dto';
import { ReorderDto } from '../../common/dto/reorder.dto';
import { assertOrderSnapshot, orderRevision } from '../../common/utils/order';

@Injectable()
export class CategoriesService {
  constructor(private prisma: PrismaService) {}

  /** 买家端：只返回启用中的分类，附带在售数量 */
  async listPublic() {
    const list = await this.prisma.category.findMany({
      where: { status: 'ON' },
      orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
      include: {
        _count: { select: { services: { where: { status: 'ON_SALE' } } } },
      },
    });
    return list.map((c) => ({
      id: c.id,
      name: c.name,
      subtitle: c.subtitle,
      icon: c.icon,
      cover: absoluteMediaUrl(c.cover),
      count: c._count.services,
    }));
  }

  /** 后台：全量（含下线），附带总数 */
  async sortList() {
    const items = await this.prisma.category.findMany({ orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] });
    return { items, revision: orderRevision(items) };
  }

  async reorder(dto: ReorderDto) {
    await this.prisma.$transaction(async tx => {
      const rows = await tx.category.findMany({ orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] });
      assertOrderSnapshot(rows, dto.ids, dto.revision);
      for (const [sort, id] of dto.ids.entries()) await tx.category.update({ where: { id }, data: { sort } });
    });
    return this.sortList();
  }

  async listAdmin() {
    const list = await this.prisma.category.findMany({
      orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }],
      include: { _count: { select: { services: true } } },
    });
    return list.map((c) => ({ ...c, serviceCount: c._count.services, _count: undefined }));
  }

  async create(dto: CreateCategoryDto) {
    return this.prisma.category.create({
      data: {
        name: dto.name,
        subtitle: dto.subtitle ?? '',
        icon: dto.icon ?? '',
        cover: dto.cover ?? '',
        sort: dto.sort ?? 99,
        status: dto.status ?? 'ON',
      },
    });
  }

  async update(id: string, dto: UpdateCategoryDto) {
    await this.ensure(id);
    return this.prisma.category.update({
      where: { id },
      data: {
        name: dto.name,
        subtitle: dto.subtitle,
        icon: dto.icon,
        cover: dto.cover,
        sort: dto.sort,
        status: dto.status,
      },
    });
  }

  async remove(id: string) {
    await this.ensure(id);
    const count = await this.prisma.service.count({ where: { categoryId: id } });
    if (count > 0) {
      throw new NotFoundException(`该分类下还有 ${count} 个服务，请先移除或转移`);
    }
    await this.prisma.category.delete({ where: { id } });
    return { id };
  }

  private async ensure(id: string) {
    const c = await this.prisma.category.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('分类不存在');
    return c;
  }
}


