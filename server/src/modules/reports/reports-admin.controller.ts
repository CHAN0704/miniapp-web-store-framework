import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { ReportPolicyDto, ReportPolicyService } from './report-policy.service';
import { ReportsService } from './reports.service';
import { ReportDesignPolicyDto } from './report-design';
import { ReportUpstreamService } from './report-upstream.service';
import { ReportUpstreamsDto, ReportUpstreamTestDto } from './report-upstream.dto';

@Roles('ADMIN')
@Controller('admin/reports')
export class ReportsAdminController {
  constructor(private reports: ReportsService, private policy: ReportPolicyService, private prisma: PrismaService, private upstreams: ReportUpstreamService) {}
  @Get('upstreams') getUpstreams() { return this.upstreams.view(); }
  @Put('upstreams') saveUpstreams(@CurrentUser('id') uid: string, @Body() dto: ReportUpstreamsDto) { return this.upstreams.save(uid, dto); }
  @Post('upstreams/test') testUpstream(@CurrentUser('id') uid: string, @Body() dto: ReportUpstreamTestDto) { return this.upstreams.test(uid, dto.slot, dto.settings); }
  @Post('upstreams/swap') swapUpstreams(@CurrentUser('id') uid: string) { return this.upstreams.swap(uid); }
  @Get('policy') async getPolicy() { return { policy: await this.policy.policy(), readiness: this.reports.status() }; }
  @Get('design') async getDesign() { return { design: await this.policy.design(), skillVersion: '2026-12-06' }; }
  @Put('design') updateDesign(@CurrentUser('id') uid: string, @Body() dto: ReportDesignPolicyDto) { return this.policy.updateDesign(uid, dto); }
  @Put('policy') update(@CurrentUser('id') uid: string, @Body() dto: ReportPolicyDto) { return this.policy.update(uid, dto); }
  @Get('audit') audit(@Query('page') page: string) { return this.policy.logs(Math.min(100000, Math.max(1, Number(page) || 1))); }
  @Delete('projects/:id') remove(@CurrentUser('id') uid: string, @Param('id') id: string) { return this.reports.softDeleteByAdmin(uid, id); }
  @Get('jobs') async jobs() {
    const rows = await this.prisma.reportVersion.findMany({ where: { project: { hiddenAt: null } }, orderBy: { createdAt: 'desc' }, take: 50, include: { project: { select: { title: true, userId: true, busy: true } }, order: { select: { orderNo: true, status: true } } } });
    return rows.map(v => ({ id: v.id, projectId: v.projectId, title: v.project.title, userId: v.project.userId, number: v.number, kind: v.kind, status: v.status, error: v.error, createdAt: v.createdAt, order: v.order, busy: v.project.busy }));
  }
}
