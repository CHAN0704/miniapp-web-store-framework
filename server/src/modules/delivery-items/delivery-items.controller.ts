import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Query, Req, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { createReadStream, mkdirSync, statSync } from 'fs';
import * as path from 'path';
import { randomBytes } from 'crypto';
import type { Request, Response } from 'express';
// INTEGRATE: adjust these two imports to the project's real decorator paths (see codex-task.md).
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { DeliveryItemsService, deliveryAssetDir } from './delivery-items.service';
import { uploadLimits } from './delivery-security';

function origin(req: Request) {
  return (process.env.PUBLIC_BASE_URL || process.env.WECHAT_SITE_ORIGIN || 'http://127.0.0.1:3000').replace(/\/$/, '');
}
function viewer(req: Request) {
  const u: any = (req as any).user || {};
  return { id: u.id || u.sub || u.userId, role: u.role };
}
function tmpDir() {
  const dir = path.join(deliveryAssetDir(), 'tmp');
  mkdirSync(dir, { recursive: true, mode: 0o750 });
  return dir;
}

/** Streams a private file with Range support (video seek) and safe headers. */
function sendFile(res: Response, req: Request, file: { path: string; mime: string; name: string; kind: string }, download: boolean) {
  const stat = statSync(file.path);
  const encoded = encodeURIComponent(file.name);
  res.setHeader('Content-Type', file.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'");
  const inline = !download && (file.kind === 'IMAGE' || file.kind === 'VIDEO' || file.mime === 'application/pdf');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encoded}`);
  res.setHeader('Accept-Ranges', 'bytes');
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
  if (range) {
    const start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
    if (start >= stat.size || start > end) { res.status(416).setHeader('Content-Range', `bytes */${stat.size}`); res.end(); return; }
    res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
    res.setHeader('Content-Length', String(end - start + 1));
    createReadStream(file.path, { start, end }).pipe(res);
    return;
  }
  res.setHeader('Content-Length', String(stat.size));
  createReadStream(file.path).pipe(res);
}

/** Buyer-facing endpoints. List requires login (global JWT guard); files use short signed links only. */
@Controller()
export class DeliveryItemsController {
  constructor(private delivery: DeliveryItemsService) {}

  @Get('orders/:id/delivery-items')
  list(@Param('id') id: string, @Req() req: Request) {
    return this.delivery.listForViewer(id, viewer(req), origin(req));
  }

  @Public()
  @Get('delivery/files/:orderId/:itemId')
  async file(@Param('orderId') orderId: string, @Param('itemId') itemId: string, @Query('exp') exp: string, @Query('sig') sig: string, @Query('download') download: string, @Req() req: Request, @Res() res: Response) {
    const file = await this.delivery.resolveOrderFile(orderId, itemId, Number(exp), String(sig || ''));
    sendFile(res, req, file, download === '1');
  }

  @Public()
  @Get('delivery/assets/:assetId')
  async asset(@Param('assetId') assetId: string, @Query('exp') exp: string, @Query('sig') sig: string, @Req() req: Request, @Res() res: Response) {
    const file = await this.delivery.resolveAssetPreview(assetId, Number(exp), String(sig || ''));
    sendFile(res, req, file, false);
  }
}

/** Admin endpoints (ADMIN role). */
@Roles('ADMIN')
@Controller('admin')
export class AdminDeliveryItemsController {
  constructor(private delivery: DeliveryItemsService) {}

  @Post('delivery-assets')
  @UseInterceptors(FileInterceptor('file', {
    storage: diskStorage({ destination: (_req, _file, cb) => cb(null, tmpDir()), filename: (_req, _file, cb) => cb(null, `${Date.now()}-${randomBytes(6).toString('hex')}.part`) }),
    limits: { fileSize: Math.max(...Object.values(uploadLimits())), files: 1 },
  }))
  async upload(@UploadedFile() file: Express.Multer.File, @Req() req: Request) {
    if (!file) throw new BadRequestException('请选择文件');
    // Busboy decodes filenames as latin1; recover UTF-8 Chinese names.
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
    const asset = await this.delivery.storeUpload(file.path, name, file.size);
    return { ...asset, previewUrl: this.delivery.signAssetPreview(asset.id, origin(req)) };
  }

  @Get('delivery-assets/:id/preview')
  preview(@Param('id') id: string, @Req() req: Request) {
    return { url: this.delivery.signAssetPreview(id, origin(req)) };
  }

  @Get('orders/:id/delivery-items')
  list(@Param('id') id: string, @Req() req: Request) {
    return this.delivery.listForViewer(id, { id: 'admin', role: 'ADMIN' }, origin(req));
  }

  @Post('orders/:id/delivery-items')
  add(@Param('id') id: string, @Body() body: unknown) {
    return this.delivery.addManual(id, body);
  }

  @Delete('orders/:id/delivery-items/:itemId')
  remove(@Param('id') id: string, @Param('itemId') itemId: string) {
    return this.delivery.removeManual(id, itemId);
  }

  @Post('orders/:id/delivery-items/resnapshot')
  resnapshot(@Param('id') id: string) {
    return this.delivery.snapshotForOrder(id).then(created => ({ created }));
  }
}
