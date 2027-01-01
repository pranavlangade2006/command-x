import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module.cjs';
import { AnalyticsModule } from '../analytics/analytics.module.cjs';
import { ReportsService } from './reports.service.cjs';
import { ReportsController } from './reports.controller.cjs';

@Module({ imports: [DatabaseModule, AnalyticsModule], providers: [ReportsService], controllers: [ReportsController] })
export class ReportsModule {}
