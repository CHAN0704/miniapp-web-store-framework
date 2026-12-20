import {
  BadRequestException,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
  Req,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { existsSync, mkdirSync } from 'fs';

const UPLOAD_DIR = join(process.cwd(), 'uploads');
if (!existsSync(UPLOAD_DIR)) mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf', '.zip'];

@Controller('upload')
export class UploadController {
  constructor(private config: ConfigService) {}

  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: UPLOAD_DIR,
        filename: (_req, file, cb) => {
          const ext = extname(file.originalname).toLowerCase();
          const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
          cb(null, name);
        },
      }),
      limits: { fileSize: 20 * 1024 * 1024 }, // 20MB
      fileFilter: (_req, file, cb) => {
        const ext = extname(file.originalname).toLowerCase();
        if (!ALLOWED.includes(ext)) {
          return cb(new BadRequestException(`不支持的文件类型：${ext}`), false);
        }
        cb(null, true);
      },
    }),
  )
  upload(@UploadedFile() file: Express.Multer.File, @Req() request: any) {
    if (!file) throw new BadRequestException('请选择文件');
    // PUBLIC_BASE_URL explicitly wins; production otherwise uses the HTTPS host
    // that reached Nginx instead of returning an unusable localhost URL.
    const configured = this.config.get('PUBLIC_BASE_URL');
    const protocol = request.headers['x-forwarded-proto']?.split(',')[0]?.trim() || request.protocol;
    const host = request.headers['x-forwarded-host']?.split(',')[0]?.trim() || request.headers.host;
    const base = configured || `${protocol}://${host}`;
    return {
      filename: file.filename,
      size: file.size,
      url: `${base}/uploads/${file.filename}`,
      path: `/uploads/${file.filename}`,
    };
  }
}
