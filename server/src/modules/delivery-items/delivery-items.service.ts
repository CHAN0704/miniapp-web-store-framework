import { BadRequestException, Injectable, Logger, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { createReadStream, promises as fs } from 'fs';
import * as path from 'path';
import { PrismaService } from '../../prisma/prisma.service';
import {
  DeliveryItem, PAID_STATUSES, canViewDelivery, deliverySigningKey, normalizeDeliveryItems, planSnapshot,
  signDeliveryLink, sniffUpload, uploadLimits, verifyDeliveryLink,
} from './delivery-security';

export interface Viewer { id?: string; role?: string }

/** Private storage root. Must NOT be under any nginx-served directory. */
export function deliveryAssetDir() {
  return process.env.DELIVERY_ASSET_DIR || './data/delivery-assets';
}

@Injectable()
export class DeliveryItemsService {
  private logger = new Logger(DeliveryItemsService.name);
  constructor(private prisma: PrismaService) {}

  // ------------------------------------------------------------- admin: assets
  /** Called after multer wrote the upload to a temp file inside deliveryAssetDir()/tmp. */
  async storeUpload(tempPath: string, originalName: string, size: number) {
    try {
      const fh = await fs.open(tempPath, 'r');
      const head = Buffer.alloc(4100);
      await fh.read(head, 0, head.length, 0);
      await fh.close();
      const sniff = sniffUpload(originalName, head);
      if (!sniff) throw new BadRequestException('文件类型不支持或与扩展名不符。支持：图片 JPG/PNG/WebP/GIF，视频 MP4/MOV/WebM，文件 PDF/Word/Excel/PPT/ZIP/RAR/7Z/TXT');
      const limit = uploadLimits()[sniff.kind];
      if (size > limit) throw new PayloadTooLargeException(`${sniff.kind === 'VIDEO' ? '视频' : sniff.kind === 'IMAGE' ? '图片' : '文件'}不能超过 ${Math.round(limit / 1024 / 1024)}MB`);
      const sha256 = await new Promise<string>((resolve, reject) => {
        const h = createHash('sha256');
        createReadStream(tempPath).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
      });
      const month = new Date().toISOString().slice(0, 7);
      const storageKey = `${month}/${randomBytes(16).toString('hex')}.${sniff.ext}`;
      const target = path.join(deliveryAssetDir(), storageKey);
      await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o750 });
      await fs.rename(tempPath, target);
      await fs.chmod(target, 0o640);
      const asset = await this.prisma.deliveryAsset.create({
        data: { kind: sniff.kind, originalName: path.basename(originalName).slice(0, 120), mime: sniff.mime, ext: sniff.ext, size, sha256, storageKey },
      });
      return { id: asset.id, kind: asset.kind, originalName: asset.originalName, size: asset.size, mime: asset.mime };
    } finally {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
    }
  }

  // ------------------------------------------------------------- product items
  /** Validate admin input before saving Service.deliveryItems; referenced assets must exist. */
  async validateProductItems(raw: unknown): Promise<DeliveryItem[]> {
    const items = normalizeDeliveryItems(raw);
    const ids = [...new Set(items.map(i => i.assetId).filter(Boolean))];
    if (ids.length) {
      const found = await this.prisma.deliveryAsset.findMany({ where: { id: { in: ids } }, select: { id: true } });
      if (found.length !== ids.length) throw new BadRequestException('发货内容里有文件不存在，请重新上传');
    }
    return items;
  }

  // ------------------------------------------------------------- payment hook
  /**
   * Snapshot product delivery items onto the order. Safe to call from markPaid, notify, return page and reconciliation:
   * repeated calls create nothing (planSnapshot + @@unique([orderId, sourceKey]) + P2002 swallow).
   */
  async snapshotForOrder(orderId: string): Promise<number> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { id: true, status: true, serviceId: true } });
    if (!order || !PAID_STATUSES.includes(order.status)) return 0;
    const service = await this.prisma.service.findUnique({ where: { id: order.serviceId }, select: { deliveryItems: true } as any }) as any;
    let productItems: DeliveryItem[] = [];
    try { productItems = normalizeDeliveryItems(JSON.parse(service?.deliveryItems || '[]')); } catch { productItems = []; }
    if (!productItems.length) return 0;
    try {
      return await this.prisma.$transaction(async tx => {
        const existing = await tx.orderDeliveryItem.findMany({ where: { orderId }, select: { sourceKey: true } });
        const rows = planSnapshot(orderId, productItems, existing.map(e => e.sourceKey));
        for (const row of rows) await tx.orderDeliveryItem.create({ data: row });
        return rows.length;
      });
    } catch (error: any) {
      if (error?.code === 'P2002') return 0; // concurrent notify/reconcile already created them
      this.logger.error(`DELIVERY_SNAPSHOT_FAILED ${orderId}`);
      throw error;
    }
  }

  // ------------------------------------------------------------- admin: manual re-send
  async addManual(orderId: string, raw: unknown) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { id: true } });
    if (!order) throw new NotFoundException('订单不存在');
    const [item] = await this.validateProductItems([raw]);
    if (!item) throw new BadRequestException('补发内容无效：链接需以 http(s) 开头，文件需先上传，文字不能为空');
    const max = await this.prisma.orderDeliveryItem.aggregate({ where: { orderId }, _max: { sort: true } });
    return this.prisma.orderDeliveryItem.create({
      data: { orderId, source: 'MANUAL', sourceKey: `manual:${randomBytes(8).toString('hex')}`, type: item.type, title: item.title, url: item.url, assetId: item.assetId || null, text: item.text, sort: (max._max.sort ?? -1) + 1 },
    });
  }

  async removeManual(orderId: string, itemId: string) {
    // Only admin re-sends may be removed; product snapshots stay with the paid order.
    const row = await this.prisma.orderDeliveryItem.findFirst({ where: { id: itemId, orderId, source: 'MANUAL' } });
    if (!row) throw new NotFoundException('交付内容不存在或不可删除');
    await this.prisma.orderDeliveryItem.delete({ where: { id: row.id } });
    return { id: row.id };
  }

  // ------------------------------------------------------------- buyer / admin read
  async listForViewer(orderId: string, viewer: Viewer, origin: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { id: true, userId: true, status: true } });
    if (!order) throw new NotFoundException('订单不存在');
    const access = canViewDelivery(order, viewer);
    if (access === 'not-found') throw new NotFoundException('订单不存在');
    if (access === 'unpaid') return { visible: false, items: [], notice: '付款后可在本页查看和下载交付内容，无需微信联系。' };
    // Late-binding safety net: if payment landed through a path that missed the hook, snapshot now (idempotent).
    if (PAID_STATUSES.includes(order.status)) await this.snapshotForOrder(orderId).catch(() => 0);
    const rows = await this.prisma.orderDeliveryItem.findMany({ where: { orderId }, orderBy: [{ sort: 'asc' }, { createdAt: 'asc' }], include: { asset: true } });
    const copySetting = await this.prisma.setting.findUnique({ where: { key: 'delivery.copyDownloadLink' } });
    const key = deliverySigningKey();
    return {
      visible: true,
      allowCopyDownload: copySetting?.value === '1',
      notice: '点击文件可直接下载并打开，预览右上角可保存或发送。',
      items: rows.map(r => {
        const base: Record<string, unknown> = { id: r.id, type: r.type, title: r.title, text: r.text, createdAt: r.createdAt };
        if (viewer.role === 'ADMIN') base.source = r.source; // buyers never see internal source
        if (!r.assetId || !r.asset) return { ...base, url: r.url };
        const { exp, sig } = signDeliveryLink(key, `order:${orderId}`, r.id, r.assetId);
        const q = `exp=${exp}&sig=${encodeURIComponent(sig)}`;
        return {
          ...base,
          url: `${origin}/api/delivery/files/${encodeURIComponent(orderId)}/${encodeURIComponent(r.id)}?${q}`,
          downloadUrl: `${origin}/api/delivery/files/${encodeURIComponent(orderId)}/${encodeURIComponent(r.id)}?${q}&download=1`,
          fileName: r.asset.originalName, size: r.asset.size, mime: r.asset.mime, expiresAt: exp,
        };
      }),
    };
  }

  /** Admin preview link for a product-level asset (no order yet). Scope "asset". */
  signAssetPreview(assetId: string, origin: string) {
    const { exp, sig } = signDeliveryLink(deliverySigningKey(), 'asset', assetId, assetId);
    return `${origin}/api/delivery/assets/${encodeURIComponent(assetId)}?exp=${exp}&sig=${encodeURIComponent(sig)}`;
  }

  // ------------------------------------------------------------- signed file resolution
  async resolveOrderFile(orderId: string, itemId: string, exp: number, sig: string) {
    const row = await this.prisma.orderDeliveryItem.findFirst({ where: { id: itemId, orderId }, include: { asset: true, order: { select: { status: true } } } });
    if (!row?.asset || !row.assetId) throw new NotFoundException();
    if (!verifyDeliveryLink(deliverySigningKey(), `order:${orderId}`, itemId, row.assetId, exp, sig)) throw new NotFoundException();
    if (!PAID_STATUSES.includes(row.order.status)) throw new NotFoundException();
    return this.assetFile(row.asset);
  }

  async resolveAssetPreview(assetId: string, exp: number, sig: string) {
    if (!verifyDeliveryLink(deliverySigningKey(), 'asset', assetId, assetId, exp, sig)) throw new NotFoundException();
    const asset = await this.prisma.deliveryAsset.findUnique({ where: { id: assetId } });
    if (!asset) throw new NotFoundException();
    return this.assetFile(asset);
  }

  private assetFile(asset: { storageKey: string; mime: string; originalName: string; size: number; kind: string }) {
    const root = path.resolve(deliveryAssetDir());
    const full = path.resolve(root, asset.storageKey);
    if (!full.startsWith(root + path.sep)) throw new NotFoundException();
    return { path: full, mime: asset.mime, name: asset.originalName, size: asset.size, kind: asset.kind };
  }
}
