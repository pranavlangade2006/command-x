import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module.cjs';
import { AnalyticsService } from './analytics.service.cjs';
import { ReflectionService } from './reflection.service.cjs';

@Module({ imports: [DatabaseModule], providers: [AnalyticsService, ReflectionService], exports: [AnalyticsService] })
export class AnalyticsModule {}
