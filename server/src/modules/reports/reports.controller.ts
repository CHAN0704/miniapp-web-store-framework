import { Body, Controller, Delete, Get, Param, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { ReportsService } from './reports.service';
import { CreateReportDto, SubmitReportDto } from './report.dto';

@Controller('reports')
export class ReportsController {
  constructor(private reports: ReportsService) {}
  @Public() @Get('status') status() { return this.reports.publicStatus(); }
  @Post('attachments')
  @UseInterceptors(FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  upload(@CurrentUser('id') uid: string, @UploadedFile() file: Express.Multer.File) { return this.reports.upload(uid, file); }
  @Public() @Get('previews/:version/:page')
  async preview(@Param('version') version: string, @Param('page') page: string, @Query('uid') uid: string, @Query('expires') expires: string, @Query('token') token: string, @Res() res: Response) {
    const file = await this.reports.preview(version, Number(page), uid, Number(expires), token);
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(file);
  }
  @Get() list(@CurrentUser('id') uid: string, @Query('serviceId') serviceId: string) { return this.reports.list(uid, serviceId); }
  @Post() create(@CurrentUser('id') uid: string, @Body() dto: CreateReportDto) { return this.reports.create(uid, dto); }
  @Get(':id') detail(@CurrentUser('id') uid: string, @Param('id') id: string) { return this.reports.detail(uid, id); }
  @Delete(':id') remove(@CurrentUser('id') uid: string, @Param('id') id: string) { return this.reports.remove(uid, id); }
  @Post(':id/revisions') revise(@CurrentUser('id') uid: string, @Param('id') id: string, @Body() dto: SubmitReportDto) { return this.reports.revise(uid, id, dto); }
  @Post(':id/versions/:version/checkout') checkout(@CurrentUser('id') uid: string, @Param('id') id: string, @Param('version') version: string) { return this.reports.checkout(uid, id, version); }
  @Post(':id/versions/:version/retry') retry(@CurrentUser('id') uid: string, @Param('id') id: string, @Param('version') version: string) { return this.reports.retry(uid, id, version); }
  @Post(':id/versions/:version/cancel') cancel(@CurrentUser('id') uid: string, @Param('id') id: string, @Param('version') version: string) { return this.reports.cancelRevision(uid, id, version); }
  @Get(':id/versions/:version/files/:format')
  async download(@CurrentUser('id') uid: string, @Param('id') id: string, @Param('version') version: string, @Param('format') format: string, @Res() res: Response) {
    const file = await this.reports.file(uid, id, version, format);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.download(file.path, file.name);
  }
}
