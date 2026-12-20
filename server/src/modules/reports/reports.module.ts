import { Module } from '@nestjs/common';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { CodexReportProvider } from './codex-report.provider';
import { ReportStorage } from './report-storage.service';
import { ReportPolicyService } from './report-policy.service';
import { ReportsAdminController } from './reports-admin.controller';
import { ReportUpstreamService } from './report-upstream.service';

@Module({ controllers: [ReportsController, ReportsAdminController], providers: [ReportsService, CodexReportProvider, ReportStorage, ReportPolicyService, ReportUpstreamService] })
export class ReportsModule {}
