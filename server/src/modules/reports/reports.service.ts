import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { readFile } from 'fs/promises';
import { join } from 'path';
import { PrismaService } from '../../prisma/prisma.service';
import { generateOrderNo } from '../../common/utils/order-no';
import { CodexReportProvider } from './codex-report.provider';
import { ReportStorage } from './report-storage.service';
import { CreateReportDto, SubmitReportDto } from './report.dto';
import { ReportPolicyService, SafetyDecision } from './report-policy.service';
import { reportProgress } from './report-progress';
import { isRetryableReportError, reportErrorCode, reportErrorMessage } from './report-errors';
import { REPORT_DOWNLOAD_NOTICE } from './report-copy';
import { PPT_SERVICE, PPT_NOTICE, CareerDeck, deckPages } from './career-ppt';
import { applyCoverPalette } from './report-design';
import { museContent, validateMuseDesign } from './slidemuse-design';

const PAID = ['PAID', 'DELIVERED', 'COMPLETED'];
/** 未购买的报告预览保留 24 小时，超时自动隐藏（软删除），不再占用额度 */
const PREVIEW_TTL_MS = 24 * 60 * 60 * 1000;
/** 后台定时清理的检查间隔（10 分钟一次，成本极低） */
const PREVIEW_PURGE_INTERVAL_MS = 10 * 60 * 1000;
/** 每日预览条数上限（未配置时） */
const DAILY_PREVIEW_LIMIT = 5;
/** 待购买预览条数上限（未配置时） */
const UNPAID_PREVIEW_LIMIT = 5;

function sniffImageMime(buffer?: Buffer): string {
  if (!buffer) return '';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 4 && buffer[0] === 0x89 && buffer.subarray(1, 4).toString('ascii') === 'PNG') return 'image/png';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}

function normalizeImageMime(file: Express.Multer.File): string {
  const sniffed = sniffImageMime(file.buffer);
  if (sniffed) return sniffed;
  const raw = String(file.mimetype || '').toLowerCase().trim();
  const name = String(file.originalname || '').toLowerCase();
  if (raw === 'image/jpg' || raw === 'image/pjpeg') return 'image/jpeg';
  if (raw === 'image/x-png') return 'image/png';
  if (raw === 'image/jpeg' || raw === 'image/png' || raw === 'image/webp') return raw;
  if (!raw || raw === 'application/octet-stream') {
    if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
    if (name.endsWith('.png')) return 'image/png';
    if (name.endsWith('.webp')) return 'image/webp';
  }
  return '';
}

@Injectable()
export class ReportsService implements OnModuleInit, OnModuleDestroy {
  private logger = new Logger(ReportsService.name);
  private timer: ReturnType<typeof setInterval>;
  private purgeTimer: ReturnType<typeof setInterval>;
  private purgeBootTimer: ReturnType<typeof setTimeout>;
  private purging = false;
  private running = false;
  private rendererReady = false;
  private mutation = Promise.resolve();
  constructor(private prisma: PrismaService, private config: ConfigService, private provider: CodexReportProvider, private storage: ReportStorage, private policy: ReportPolicyService) {}

  async onModuleInit() {
    this.rendererReady = await this.storage.ready();
    this.timer = setInterval(() => { void this.tick().catch(() => this.logger.error('REPORT_WORKER_TICK_FAILED')); }, 3000);
    this.timer.unref();

    // 定时清理过期未购买预览：启动 30 秒后先跑一次（补停机期间积压的），之后每 10 分钟一次
    this.purgeBootTimer = setTimeout(() => { void this.runScheduledPurge(); }, 30_000);
    this.purgeBootTimer.unref();
    this.purgeTimer = setInterval(() => { void this.runScheduledPurge(); }, PREVIEW_PURGE_INTERVAL_MS);
    this.purgeTimer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
    clearInterval(this.purgeTimer);
    clearTimeout(this.purgeBootTimer);
  }

  /** 后台定时清理，失败只记日志，不影响服务 */
  private async runScheduledPurge() {
    if (this.purging) return;
    this.purging = true;
    try {
      const count = await this.purgeExpiredPreviews();
      if (count > 0) this.logger.log(`PREVIEW_PURGE scheduled: ${count} expired unpaid preview(s) hidden`);
    } catch (e: any) {
      this.logger.warn(`PREVIEW_PURGE failed: ${String(e?.message || e).slice(0, 160)}`);
    } finally {
      this.purging = false;
    }
  }
  // SQLite has one writer. Serialize local mutations; conditional updates still enforce claims in DB.
  private async serial<T>(action: () => Promise<T>): Promise<T> {
    const next = this.mutation.then(action);
    this.mutation = next.then(() => {}, () => {});
    return next;
  }
  status() {
    const available = this.provider.readiness() && this.rendererReady;
    return { available, reason: available ? '' : 'AI 报告服务正在配置，暂不可提交或付款', freeRevisions: 1 };
  }
  async publicStatus() {
    const design = await this.policy.design();
    return { ...this.status(), upstreamDisclosure: this.provider?.disclosure?.() || '第三方 AI 接口服务',
      pptDesignMode: this.storage.museEnabled() ? 'ai-page-design' : 'theme-layout',
      defaultPageMin: design.defaultPageMin, defaultPageMax: design.defaultPageMax, requirementsPlaceholder: design.requirementsPlaceholder };
  }
  private assertReady() { if (!this.status().available) throw new ServiceUnavailableException(this.status().reason); }
  private async attachments(userId: string, ids: string[]) {
    if (new Set(ids).size !== ids.length || ids.length > 7) throw new BadRequestException('最多添加七张不同图片');
    const rows = await this.prisma.reportAttachment.findMany({ where: { id: { in: ids }, userId } });
    if (rows.length !== ids.length) throw new BadRequestException('附件不存在或不属于当前账号');
    return rows;
  }
  async upload(userId: string, file: Express.Multer.File) {
    this.assertReady();
    const mime = file ? normalizeImageMime(file) : '';
    const sniffed = sniffImageMime(file?.buffer);
    const reject = (reason: string, message: string): never => {
      this.logger.warn(`REPORT_UPLOAD_REJECT ${JSON.stringify({ reason, size: file?.size || 0, mime: file?.mimetype || '', originalname: file?.originalname || '', sniffed: sniffed || 'unknown' })}`);
      throw new BadRequestException(message);
    };
    if (!file?.buffer?.length) reject('missing', '未收到图片文件，请重新选择图片后上传');
    if (file.size > 5 * 1024 * 1024 || file.buffer.length > 5 * 1024 * 1024) reject('oversize', '图片大小超过 5MB，请压缩后重试');
    if (!mime || !sniffed) reject('format', '图片格式不支持或文件损坏，请使用 JPG、PNG 或 WebP 图片（不支持 HEIC）');
    file.mimetype = mime;
    const count = await this.prisma.reportAttachment.count({ where: { userId, createdAt: { gt: new Date(Date.now() - 86400000) } } });
    if (count >= 20) reject('daily_limit', '今日图片上传次数已达上限');
    const id = randomUUID();
    try { await this.storage.saveAttachment(id, file.buffer); }
    catch (e: any) { reject('processing', String(e?.message || '').includes('RENDER') ? '图片处理失败，请换用正常的 JPG / PNG / WebP 图片' : '图片无法读取，请换用正常的 JPG / PNG / WebP 图片'); }
    return this.prisma.reportAttachment.create({ data: { id, userId, name: (file.originalname || '需求图片').slice(0, 100) }, select: { id: true, name: true } });
  }
  /**
   * 清理超过 24 小时仍未购买的预览：软删除（hiddenAt）并关闭残留待支付订单。
   * 只处理非制作中、且从未付款过的项目。
   */
  private async purgeExpiredPreviews(userId?: string) {
    const cutoff = new Date(Date.now() - PREVIEW_TTL_MS);
    const expired = await this.prisma.reportProject.findMany({
      where: {
        ...(userId ? { userId } : {}),
        hiddenAt: null,
        busy: false,
        createdAt: { lt: cutoff },
        // 从未有过已付款版本的才算“未购买”
        versions: { none: { order: { is: { status: { in: PAID } } } } },
      },
      select: { id: true },
    });
    if (!expired.length) return 0;
    const ids = expired.map((x) => x.id);
    await this.prisma.$transaction(async (tx) => {
      const pendings = await tx.reportVersion.findMany({
        where: { projectId: { in: ids }, orderId: { not: null }, order: { is: { status: 'PENDING' } } },
        select: { orderId: true },
      });
      const orderIds = pendings.map((v) => v.orderId).filter((v): v is string => Boolean(v));
      if (orderIds.length) {
        await tx.order.updateMany({
          where: { id: { in: orderIds }, status: 'PENDING' },
          data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: 'PREVIEW_EXPIRED' },
        });
      }
      await tx.reportProject.updateMany({ where: { id: { in: ids }, hiddenAt: null }, data: { hiddenAt: new Date() } });
    });
    this.logger.log(`purged ${ids.length} expired unpaid preview(s)${userId ? ` for ${userId}` : ''}`);
    return ids.length;
  }

  private deckAttachments(dto: SubmitReportDto, isPpt: boolean, initial = false) {
    if (!isPpt) return JSON.stringify(dto.attachmentIds);
    if (!Array.isArray(dto.slideImageIds)) throw new BadRequestException('请使用支持 PPT 的新版客户端重新打开商品');
    if (dto.slideImageIds.some(id => !dto.attachmentIds.includes(id))) throw new BadRequestException('入稿照片必须来自本次上传');
    if (initial) {
      let count: number | undefined;
      try { count = deckPages(dto.requirements); } catch { throw new BadRequestException('请选择 5 至 24 页（含封面）'); }
      if (count && dto.slideImageIds.length >= count) throw new BadRequestException('每个内页最多放一张照片，请增加页数或减少入稿图片');
    }
    return JSON.stringify(dto.attachmentIds.map(id => dto.slideImageIds.includes(id) ? '+' + id : id));
  }
  async create(userId: string, dto: CreateReportDto) {
    this.assertReady();
    await this.policy.inspect(userId, dto.requirements);
    await this.attachments(userId, dto.attachmentIds);
    return this.serial(async () => {
      // 先清掉过期未购买预览，避免历史记录永久占用额度
      await this.purgeExpiredPreviews(userId);
      return this.prisma.$transaction(async tx => {
      const service = await tx.service.findUnique({ where: { id: dto.serviceId }, include: { category: true } });
      if (!service || service.deliveryType !== 'AI_REPORT' || service.status !== 'ON_SALE' || service.category.status !== 'ON') throw new NotFoundException('该 AI 商品暂未上架');
      if (service.price < 1 || service.revisionPrice < 1) throw new BadRequestException('商品价格尚未配置');
      const today = new Date(Date.now() - 86400000);
      const active = await tx.reportProject.count({ where: { userId, busy: true, versions: { some: { status: { in: ['QUEUED', 'RUNNING', 'CHECKING'] } } } } });
      const daily = await tx.reportProject.count({ where: { userId, createdAt: { gt: today } } });
      const total = await tx.reportProject.count({ where: { createdAt: { gt: today } } });
      if (active) throw new BadRequestException('已有报告正在制作，请先等待完成');
      const dailyLimit = Number(this.config.get('REPORT_USER_DAILY_LIMIT') || DAILY_PREVIEW_LIMIT);
      if (daily >= dailyLimit || total >= Number(this.config.get('REPORT_DAILY_LIMIT') || 40)) throw new BadRequestException(`今日预览制作名额已满（${daily}/${dailyLimit}），请明天再试`);
      // 只统计最近 24 小时内、未隐藏的未购买预览；更早的已由 purgeExpiredPreviews 清掉。
      const unpaid = await tx.reportVersion.count({ where: {
        kind: 'INITIAL', status: 'READY',
        project: { userId, hiddenAt: null, createdAt: { gt: today } },
        OR: [{ orderId: null }, { order: { status: { in: ['PENDING', 'CANCELLED'] } } }] } });
      const unpaidLimit = Number(this.config.get('REPORT_UNPAID_PREVIEW_LIMIT') || UNPAID_PREVIEW_LIMIT);
      if (unpaid >= unpaidLimit) throw new BadRequestException(`已有 ${unpaid} 份未购买的报告预览（上限 ${unpaidLimit}），请先完成已有报告的购买，或等待过期后重试`);
      const project = await tx.reportProject.create({ data: {
        userId, serviceId: service.id, initialPrice: service.price, ...(service.id === PPT_SERVICE ? { title: '职业规划 PPT' } : {}),
        versions: { create: { number: 1, kind: 'INITIAL', requirements: dto.requirements.trim(), attachments: this.deckAttachments(dto, service.id === PPT_SERVICE, true), quotedPrice: service.price } },
      } });
      return { id: project.id };
      });
    }).catch(async error => {
      if (error instanceof BadRequestException && /名额|未购买|正在制作/.test(error.message)) {
        await this.policy.audit(userId, 'GENERATION_LIMITED', 'PREVIEW_QUOTA');
      }
      throw error;
    });
  }
  async list(userId: string, serviceId?: string) {
    await this.purgeExpiredPreviews(userId);
    const rows = await this.prisma.reportProject.findMany({ where: { userId, hiddenAt: null, ...(serviceId ? { serviceId } : {}) }, orderBy: { createdAt: 'desc' }, take: 100,
      include: { versions: { orderBy: { number: 'desc' }, take: 1, select: { status: true } } } });
    return rows.map(p => ({ id: p.id, title: p.title, serviceId: p.serviceId, createdAt: p.createdAt, status: p.versions[0]?.status, canDelete: !p.busy }));
  }
  async remove(userId: string, id: string) {
    return this.serial(() => this.prisma.$transaction(async tx => {
      const p = await tx.reportProject.findFirst({ where: { id, userId } });
      if (!p) throw new NotFoundException('报告不存在');
      if (p.hiddenAt) return { ok: true };
      if (p.busy) throw new BadRequestException('制作中或待付款的修改不能删除，请先等待完成或撤销修改');
      await tx.reportProject.update({ where: { id }, data: { hiddenAt: new Date() } });
      await tx.reportAudit.create({ data: { actorId: userId, event: 'HISTORY_DELETED', category: 'SOFT_DELETE', projectId: id,
        detail: '用户移除制作记录；订单、生成额度和售后次数保留' } });
      return { ok: true };
    }));
  }
    async softDeleteByAdmin(actorId: string, projectId: string) {
    return this.serial(() => this.prisma.$transaction(async tx => {
      const p = await tx.reportProject.findFirst({ where: { id: projectId } });
      if (!p || p.hiddenAt) throw new NotFoundException('报告不存在');
      if (p.busy) throw new BadRequestException('制作中或待付款的修改不能删除，请先等待完成或撤销修改');
      await tx.reportProject.update({ where: { id: projectId }, data: { hiddenAt: new Date() } });
      await tx.reportAudit.create({ data: { actorId, event: 'HISTORY_DELETED', category: 'SOFT_DELETE', projectId,
        detail: '管理员移除制作记录；订单、生成额度和售后次数保留' } });
      return { ok: true, deleted: true };
    }));
  }
  private async owned(userId: string, id: string) {
    const p = await this.prisma.reportProject.findFirst({ where: { id, userId }, include: { service: true, versions: { orderBy: { number: 'asc' }, include: { order: true } } } });
    if (!p) throw new NotFoundException('报告不存在');
    return p;
  }
  private paid(order: any) { return Boolean(order && PAID.includes(order.status)); }
  async detail(userId: string, id: string) {
    const p = await this.owned(userId, id);
    const basePaid = this.paid(p.versions[0]?.order);
    const secret = this.previewSecret();
    const expires = Math.floor(Date.now() / 1000) + 600;
    return {
      id: p.id, title: p.title, serviceId: p.serviceId, createdAt: p.createdAt, initialPrice: p.initialPrice, revisionPrice: p.service.revisionPrice,
      freeRevisionUsed: p.freeRevisionUsed, basePaid, busy: p.busy, readiness: this.status(),
      versions: p.versions.map(v => ({
        id: v.id, number: v.number, kind: v.kind, requirements: v.requirements, attachmentCount: JSON.parse(v.attachments).length,
        status: v.status, error: v.error, pageCount: v.pageCount, createdAt: v.createdAt, quotedPrice: v.quotedPrice, orderId: v.orderId,
        orderStatus: v.order?.status, canDownload: v.status === 'READY' && basePaid && (v.kind !== 'PAID' || this.paid(v.order)),
        canRetry: v.status === 'FAILED' && v.attempts < 3,
        progress: reportProgress(v, Date.now(), p.serviceId === PPT_SERVICE),
        usageNotice: v.usageNotice,
        previews: v.status === 'READY' ? Array.from({ length: v.pageCount }, (_, i) => {
          const token = createHmac('sha256', secret).update(`${userId}:${v.id}:${i + 1}:${expires}`).digest('hex');
          return `/reports/previews/${v.id}/${i + 1}?uid=${encodeURIComponent(userId)}&expires=${expires}&token=${token}`;
        }) : [],
      })),
    };
  }
  private previewSecret(): string {
    const secret = this.config.get<string>('REPORT_PREVIEW_SECRET') || this.config.get<string>('JWT_SECRET');
    if (!secret) throw new ServiceUnavailableException('预览服务尚未配置');
    return secret;
  }
  async preview(id: string, page: number, userId: string, expires: number, token: string) {
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isInteger(page) || !Number.isInteger(expires) || expires < now || expires > now + 610 || !/^[a-f0-9]{64}$/.test(token || '')) throw new ForbiddenException('预览链接已失效，请刷新报告页面');
    const expected = createHmac('sha256', this.previewSecret()).update(`${userId}:${id}:${page}:${expires}`).digest('hex');
    if (!timingSafeEqual(Buffer.from(token), Buffer.from(expected))) throw new ForbiddenException('无效预览链接');
    const v = await this.prisma.reportVersion.findUnique({ where: { id }, include: { project: { include: { user: true } } } });
    if (!v || v.project.userId !== userId || v.project.user.status !== 'ACTIVE' || v.status !== 'READY' || page < 1 || page > v.pageCount) throw new NotFoundException('预览不存在');
    return join(this.storage.versionDir(id), `preview-${page}.png`);
  }
  async file(userId: string, projectId: string, versionId: string, format: string) {
    const p = await this.owned(userId, projectId);
    const ppt = p.serviceId === PPT_SERVICE;
    if (!['pdf', ppt ? 'pptx' : 'docx'].includes(format)) throw new BadRequestException('当前商品不提供此格式');
    const v = p.versions.find(v => v.id === versionId);
    if (!v || v.status !== 'READY') throw new NotFoundException('文件尚未生成');
    if (!this.paid(p.versions[0]?.order) || (v.kind === 'PAID' && !this.paid(v.order))) {
      await this.policy.audit(userId, 'DOWNLOAD_DENIED', 'PAYMENT_REQUIRED', projectId, versionId);
      throw new ForbiddenException('付款成功后才能下载正式报告');
    }
    await this.policy.audit(userId, 'DOWNLOAD_GRANTED', format, projectId, versionId);
    const content = await this.storage.content(v.id);
    const baseName = ppt ? '职业规划演示文稿' : `${content.design?.name || ''}${content.design?.className || ''}职业生涯规划书`.replace(/[\\/:*?"<>|\x00-\x1f]/g, '').slice(0, 140);
    return { path: join(this.storage.versionDir(v.id), `report.${format}`), name: `${baseName}-v${v.number}.${format}` };
  }
  async checkout(userId: string, id: string, versionId: string) {
    this.assertReady();
    return this.serial(() => this.prisma.$transaction(async tx => {
      const p = await tx.reportProject.findFirst({ where: { id, userId }, include: { service: true, versions: { orderBy: { number: 'asc' }, include: { order: true } } } });
      if (!p) throw new NotFoundException('报告不存在');
      const v = p.versions.find(v => v.id === versionId);
      if (!v || v.kind === 'FREE') throw new BadRequestException('该版本无需付款');
      if (v.kind === 'INITIAL' && v.status !== 'READY') throw new BadRequestException('请等待预览制作完成');
      if (v.kind === 'PAID' && v.status !== 'WAITING_PAYMENT') {
        if (this.paid(v.order)) return { orderId: v.orderId, paid: true };
        throw new BadRequestException('该修改版本无需再次付款');
      }
      if (v.kind !== 'INITIAL' && !this.paid(p.versions[0]?.order)) throw new ForbiddenException('首次报告尚未付款');
      if (v.order && this.paid(v.order)) return { orderId: v.orderId, paid: true };
      if (v.order && v.order.status === 'PENDING' && v.order.expireAt > new Date()) return { orderId: v.orderId, paid: false };
      if (v.order && v.order.status === 'REFUNDED') throw new BadRequestException('该订单已退款，请联系客服');
      if (v.order?.status === 'PENDING') await tx.order.updateMany({ where: { id: v.orderId, status: 'PENDING' }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: 'REPLACED' } });
      const order = await tx.order.create({ data: {
        orderNo: generateOrderNo(), userId, serviceId: p.serviceId,
        serviceTitle: p.service.title + (v.kind === 'PAID' ? ` · 第${v.number - 1}次修改` : ''), serviceCover: p.service.cover,
        price: v.quotedPrice, amount: v.quotedPrice, deliveryType: 'AI_REPORT', quantity: 1,
        remark: `${p.serviceId === PPT_SERVICE ? '职业规划 PPT' : 'AI 报告'} ${p.id} / v${v.number}`, expireAt: new Date(Date.now() + 3600000),
      } });
      await tx.reportVersion.update({ where: { id: v.id }, data: { orderId: order.id } });
      return { orderId: order.id, paid: false };
    }));
  }
  async revise(userId: string, id: string, dto: SubmitReportDto) {
    this.assertReady();
    await this.policy.inspect(userId, dto.requirements);
    await this.attachments(userId, dto.attachmentIds);
    return this.serial(() => this.prisma.$transaction(async tx => {
      const p = await tx.reportProject.findFirst({ where: { id, userId }, include: { service: true, versions: { orderBy: { number: 'asc' }, include: { order: true } } } });
      if (!p) throw new NotFoundException('报告不存在');
      if (!this.paid(p.versions[0]?.order)) throw new ForbiddenException('付款下载后可申请修改');
      const latest = p.versions.filter(v => v.status !== 'CANCELLED').pop();
      if (!['READY', 'REJECTED'].includes(latest.status)) throw new BadRequestException('请先完成当前修改或重试失败版本');
      const claim = await tx.reportProject.updateMany({ where: { id, busy: false }, data: { busy: true } });
      if (claim.count !== 1) throw new BadRequestException('已有修改正在处理');
      const kind = p.freeRevisionUsed ? 'PAID' : 'FREE';
      const count = await tx.reportVersion.count({ where: { project: { userId }, createdAt: { gt: new Date(Date.now() - 86400000) } } });
      if (count >= 15) throw new BadRequestException('今日制作次数已达上限');
      const version = await tx.reportVersion.create({ data: { projectId: id, number: p.versions[p.versions.length - 1].number + 1, kind,
        requirements: dto.requirements.trim(), attachments: this.deckAttachments(dto, p.serviceId === PPT_SERVICE), status: kind === 'PAID' ? 'CHECKING' : 'QUEUED',
        quotedPrice: kind === 'PAID' ? p.service.revisionPrice : 0 } });
      return { id: version.id, number: version.number, needsPayment: kind === 'PAID' };
    }));
  }
  async retry(userId: string, id: string, versionId: string) {
    this.assertReady();
    return this.serial(() => this.prisma.$transaction(async tx => {
      const p = await tx.reportProject.findFirst({ where: { id, userId }, include: { versions: { orderBy: { number: 'asc' }, include: { order: true } } } });
      if (!p) throw new NotFoundException('报告不存在');
      const latest = p.versions[p.versions.length - 1];
      if (latest.id !== versionId || latest.status !== 'FAILED' || latest.attempts >= 3) throw new BadRequestException('该版本暂不可重试，请联系客服');
      if (latest.kind !== 'INITIAL' && (!this.paid(p.versions[0]?.order) || latest.kind === 'PAID' && latest.safetyApproved && !this.paid(latest.order))) throw new ForbiddenException('请先确认付款状态');
      const claimed = await tx.reportProject.updateMany({ where: { id, busy: false }, data: { busy: true } });
      if (!claimed.count) throw new BadRequestException('已有任务正在处理');
      await tx.reportVersion.update({ where: { id: versionId }, data: { status: latest.kind === 'PAID' && !latest.safetyApproved ? 'CHECKING' : 'QUEUED', progressStage: 'QUEUED', startedAt: null, finishedAt: null, error: '' } });
      return { ok: true };
    }));
  }
  async cancelRevision(userId: string, id: string, versionId: string) {
    return this.serial(() => this.prisma.$transaction(async tx => {
      const p = await tx.reportProject.findFirst({ where: { id, userId }, include: { versions: { orderBy: { number: 'desc' }, take: 1, include: { order: true } } } });
      const v = p?.versions[0];
      if (!v || v.id !== versionId || v.status !== 'WAITING_PAYMENT') throw new BadRequestException('当前修改不可撤销');
      if (v.order && this.paid(v.order)) throw new BadRequestException('修改已付款，正在处理');
      if (v.order) await tx.order.updateMany({ where: { id: v.orderId, status: 'PENDING' }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: 'REPLACED' } });
      // Retain order linkage for late payment reconciliation; version remains cancelled.
      await tx.reportVersion.update({ where: { id: v.id }, data: { status: 'CANCELLED' } });
      await tx.reportProject.update({ where: { id }, data: { busy: false } });
      return { ok: true };
    }));
  }

  async tick() {
    if (this.running || !this.status().available) return;
    this.running = true;
    try {
      // Bound recovery after safety, writing/expansion, cover, at most three figures and layout.
      const stale = await this.prisma.reportVersion.findMany({ where: { status: 'RUNNING', startedAt: { lt: new Date(Date.now() - 2700000) } } });
      for (const v of stale) await this.fail(v.id, v.projectId, '制作中断，可重试；未扣除免费修改次数');
      const waiting = await this.prisma.reportVersion.findMany({ where: { status: 'WAITING_PAYMENT', order: { status: { in: PAID } } }, include: { project: { include: { versions: { where: { number: 1 }, include: { order: true } } } } } });
      for (const v of waiting) if (this.paid(v.project.versions[0]?.order)) await this.prisma.reportVersion.updateMany({ where: { id: v.id, status: 'WAITING_PAYMENT' }, data: { status: 'QUEUED' } });
      const v = await this.prisma.reportVersion.findFirst({ where: { status: { in: ['QUEUED', 'CHECKING'] } }, orderBy: { createdAt: 'asc' }, include: { project: { include: { versions: { orderBy: { number: 'asc' }, include: { order: true } } } }, order: true } });
      if (!v) return;
      const claim = await this.prisma.reportVersion.updateMany({ where: { id: v.id, status: v.status }, data: { status: 'RUNNING', progressStage: 'SECURITY', startedAt: new Date(), attempts: { increment: 1 } } });
      if (!claim.count) return;
      try {
        if (v.kind !== 'INITIAL' && (!this.paid(v.project.versions[0]?.order) || v.kind === 'PAID' && v.safetyApproved && !this.paid(v.order))) throw new Error('PAYMENT_REQUIRED');
        const prior = v.project.versions.filter(x => x.number < v.number && x.status === 'READY').pop();
        const ppt = v.project.serviceId === PPT_SERVICE;
        const rawIds: string[] = JSON.parse(v.attachments);
        const ids = rawIds.map(x => ppt ? x.replace(/^\+/, '') : x);
        await this.attachments(v.project.userId, ids);
        const paths = ids.map(id => this.storage.attachmentPath(id));
        const previous = prior ? await this.storage.content(prior.id) : undefined;
        if (previous && !ppt) previous.layout = { targetPages: prior.pageCount, maxPages: prior.pageCount, actualPages: prior.pageCount };
        const policy = await this.policy.policy();
        const decision: SafetyDecision = v.safetyApproved ? { decision: 'ALLOW', category: 'SAFE' } : await this.provider.checkSafety(v.requirements, paths, policy, ppt);
        if (decision.decision !== 'ALLOW') {
          await this.policy.audit(v.project.userId, 'INPUT_REJECTED', decision.category, v.projectId, v.id);
          await this.serial(() => this.prisma.$transaction(async tx => {
            await tx.reportVersion.update({ where: { id: v.id }, data: { status: 'REJECTED', error: this.policy.message(decision.category, policy), finishedAt: new Date() } });
            await tx.reportProject.update({ where: { id: v.projectId }, data: { busy: false } });
          }));
          return;
        }
        await this.prisma.reportVersion.update({ where: { id: v.id }, data: { safetyApproved: true,
          ...(decision.externalAiRestriction ? { usageNotice: policy.externalRequirementMessage } : {}) } });
        if (decision.externalAiRestriction) await this.policy.audit(v.project.userId, 'EXTERNAL_REQUIREMENT_NOTICE', 'USAGE_RULE', v.projectId, v.id, '资料包含外部 AI 使用限制；提示客户核对，保留原始资料及其余要求');
        if (v.kind === 'PAID' && !this.paid(v.order)) {
          await this.prisma.reportVersion.update({ where: { id: v.id }, data: { status: 'WAITING_PAYMENT' } });
          return;
        }
        await this.policy.audit(v.project.userId, 'GENERATION_STARTED', 'SAFE', v.projectId, v.id);
        await this.prisma.reportVersion.update({ where: { id: v.id }, data: { progressStage: 'WRITING' } });
        let pages: number, title: string;
        if (ppt) {
          const priorDeck = previous as unknown as CareerDeck | undefined;
          const oldPhotos = priorDeck?.photoIds || [];
          const added = ids.filter((_, i) => rawIds[i].startsWith('+'));
          const reuse = !added.length && !/(不要|去掉|删除|移除)(所有|全部|原有|之前的)?(照片|图片|配图)/.test(v.requirements);
          const photoIds = reuse ? oldPhotos : added;
          await this.attachments(v.project.userId, photoIds);
          const all = [...new Set([...ids, ...photoIds])];
          const muse = this.storage.museEnabled();
          if (muse) await this.storage.museReady();
          const inputKey = JSON.stringify([v.requirements, all, photoIds, prior?.id]);
          const cached = muse ? await this.storage.museJson(v.id, 'draft') : undefined;
          const deck: CareerDeck = cached?.inputKey === inputKey ? cached.deck : await this.provider.generateDeck(v.requirements, all.map(id => this.storage.attachmentPath(id)),
            photoIds.map(x => all.indexOf(x) + 1), priorDeck, (await this.policy.design()).additionalRules);
          deck.photoIds = photoIds;
          title = deck.title;
          if (muse) {
            await this.storage.museJson(v.id, 'draft', { inputKey, deck });
            await this.prisma.reportVersion.update({ where: { id: v.id }, data: { progressStage: 'DESIGN' } });
            const planKey = JSON.stringify(deck);
            const saved = await this.storage.museJson(v.id, 'design');
            const priorDesign = prior ? (await this.storage.museJson(prior.id, 'design'))?.design : undefined;
            const preserveVisuals = priorDesign && priorDeck && !/风格|配色|颜色|构图|排版|布局|背景|重新设计|换图|照片|去掉.*图|不要.*图/.test(v.requirements);
            const design = saved?.planKey === planKey ? validateMuseDesign(saved.design, deck)
              : await this.provider.designMuseDeck(deck, v.requirements, all.map(id => this.storage.attachmentPath(id)), preserveVisuals ? priorDesign : undefined);
            if (preserveVisuals) {
              design.style = priorDesign.style;
              const before = museContent(priorDeck), after = museContent(deck);
              after.forEach((p, i) => { if (priorDesign.pages[i] && JSON.stringify(p) === JSON.stringify(before[i])) design.pages[i] = priorDesign.pages[i]; });
              validateMuseDesign(design, deck);
            }
            await this.storage.museJson(v.id, 'design', { planKey, design });
            await this.prisma.reportVersion.update({ where: { id: v.id }, data: { progressStage: `IMAGES_0_${design.pages.length}` } });
            pages = await this.storage.renderMuseDeck(v.id, deck, design, index => this.provider.generateMusePage(design, index, deck.author),
              async (done, total) => { await this.prisma.reportVersion.update({ where: { id: v.id }, data: { progressStage: `IMAGES_${done}_${total}` } }); }, prior?.id);
            await this.prisma.reportVersion.update({ where: { id: v.id }, data: { progressStage: 'VISUAL_QA' } });
            const review = await this.provider.reviewMuseDeck(deck, Array.from({ length: pages }, (_, i) => join(this.storage.versionDir(v.id), 'slidemuse-ai', `review-${i+1}.png`)));
            await this.storage.museJson(v.id, 'design', { planKey, design, review, reviewedAt: new Date().toISOString() });
            await this.storage.museJson(v.id, 'receipt', { ...await this.storage.museJson(v.id, 'receipt'),
              visualReview: review.every(p => p.pass) ? 'automated-check-passed' : 'rejected', reviewedAt: new Date().toISOString() });
            if (review.some(p => !p.pass)) {
              // Keep the rejected version private; retry must redesign rather than silently reuse it.
              await this.storage.museJson(v.id, 'design', { rejected: true, review });
              throw new Error('IMAGE_VISUAL_REVIEW');
            }
            await this.policy.audit(v.project.userId, 'PPT_AI_VISUAL_COMPLETE', 'DESIGN', v.projectId, v.id, `${pages}页逐页AI生图、原生文字、对象审查、Office渲染和视觉质检完成`);
          } else {
          let art: Buffer | undefined, detailArt: Buffer | undefined;
          if (deck.scene && !/不要(配图|插图|封面图)|纯文字/.test(v.requirements)) {
            await this.prisma.reportVersion.update({ where: { id: v.id }, data: { progressStage: 'COVER' } });
            const [hero, detail] = await Promise.allSettled([
              this.provider.generateDeckArt(deck),
              photoIds.length < 2 ? this.provider.generateDeckArt(deck, true) : Promise.resolve(undefined),
            ]);
            if (hero.status === 'rejected' && deck.theme.startsWith('电影')) throw new Error('COVER_GENERATION');
            if (hero.status === 'fulfilled') art = hero.value;
            else await this.policy.audit(v.project.userId, 'PPT_TEXT_COVER', 'DESIGN', v.projectId, v.id, '图片服务未返回结果，改用主题文字封面');
            if (detail.status === 'fulfilled') detailArt = detail.value;
          }
          await this.prisma.reportVersion.update({ where: { id: v.id }, data: { progressStage: 'LAYOUT' } });
          pages = await this.storage.renderDeck(v.id, deck, art, detailArt);
          }
        } else {
          const report = await this.provider.generate(v.requirements, paths, previous, await this.policy.design());
          title = report.title;
          const palette = (() => { try { return applyCoverPalette(report, { seed: v.id, requirements: v.requirements, previous, hasReference: paths.length > 0 && ['visual', 'both'].includes(report.design?.referenceKind || '') }); } catch { return null; } })();
          if (palette) this.logger.log?.(`REPORT_PALETTE ${palette.key} source=${palette.source}`);
          let cover: Buffer | undefined;
          if (report.design?.cover || report.design?.template) {
            await this.prisma.reportVersion.update({ where: { id: v.id }, data: { progressStage: 'COVER' } });
            await this.policy.audit(v.project.userId, 'COVER_STARTED', 'DESIGN', v.projectId, v.id);
            cover = await this.provider.generateCover(report);
            await this.policy.audit(v.project.userId, 'COVER_COMPLETED', 'DESIGN', v.projectId, v.id);
          }
          const illustrations: Buffer[] = [];
          for (let index = 0; index < (report.illustrations?.length || 0); index++) {
            await this.prisma.reportVersion.update({ where: { id: v.id }, data: { progressStage: 'COVER' } });
            await this.policy.audit(v.project.userId, 'ILLUSTRATION_STARTED', 'DESIGN', v.projectId, v.id);
            illustrations.push(await this.provider.generateIllustration(report, index));
            await this.policy.audit(v.project.userId, 'ILLUSTRATION_COMPLETED', 'DESIGN', v.projectId, v.id);
          }
          await this.prisma.reportVersion.update({ where: { id: v.id }, data: { progressStage: 'LAYOUT' } });
          pages = await this.storage.render(v.id, report, cover, illustrations);
        }
        await this.serial(() => this.prisma.$transaction(async tx => {
          await tx.reportVersion.update({ where: { id: v.id }, data: { status: 'READY', progressStage: 'READY', pageCount: pages, finishedAt: new Date(), error: '' } });
          await tx.reportProject.update({ where: { id: v.projectId }, data: { busy: false, title, ...(v.kind === 'FREE' ? { freeRevisionUsed: true } : {}) } });
          // Only a verified paid order can receive delivery. Initial version is paid later.
          const order = v.orderId ? await tx.order.findUnique({ where: { id: v.orderId } }) : null;
          if (this.paid(order)) {
            const content = JSON.stringify({ title, items: [], note: ppt ? PPT_NOTICE : REPORT_DOWNLOAD_NOTICE, reportProjectId: v.projectId });
            await tx.orderDelivery.upsert({ where: { orderId: order.id }, create: { orderId: order.id, type: 'AI_REPORT', content }, update: { type: 'AI_REPORT', content } });
            await tx.order.updateMany({ where: { id: order.id, status: 'PAID' }, data: { status: 'DELIVERED' } });
          }
        }));
        await this.policy.audit(v.project.userId, 'GENERATION_COMPLETED', 'SAFE', v.projectId, v.id);
      } catch (error: any) {
        const code = reportErrorCode(error);
        if (code === 'AI_BALANCE') {
          await this.prisma.reportVersion.update({ where: { id: v.id }, data: { attempts: { decrement: 1 } } });
        }
        const attempts = v.attempts + 1; // claim already persisted this increment
        if (attempts < 3 && isRetryableReportError(error)) {
          await this.serial(() => this.prisma.$transaction(async tx => {
            await tx.reportVersion.update({ where: { id: v.id }, data: { status: 'QUEUED', progressStage: 'QUEUED', startedAt: null, finishedAt: null,
              error: `上游繁忙，系统正在自动重试（第${attempts}次）` } });
            await tx.reportProject.update({ where: { id: v.projectId }, data: { busy: true } });
          }));
          this.logger.warn(`REPORT_AUTO_RETRY ${code} attempt=${attempts}`);
          return;
        }
        this.logger.warn(`REPORT_FAILED ${code} attempt=${attempts}`);
        await this.fail(v.id, v.projectId, `${reportErrorMessage(error)}；未扣除免费修改次数，已付订单无需重复付款。`);
        await this.policy.audit(v.project.userId, 'GENERATION_FAILED', code === 'AI_BALANCE' ? 'AI_BALANCE' : 'SERVICE_ERROR', v.projectId, v.id);
      }
    } finally { this.running = false; }
  }
  private async fail(id: string, projectId: string, error: string) {
    await this.serial(() => this.prisma.$transaction(async tx => {
      await tx.reportVersion.update({ where: { id }, data: { status: 'FAILED', error, finishedAt: new Date() } });
      await tx.reportProject.update({ where: { id: projectId }, data: { busy: false } });
    }));
  }
}
