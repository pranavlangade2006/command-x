import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.cjs';
import { HealthController } from './health.controller.cjs';

@Module({ imports: [DatabaseModule], controllers: [HealthController] })
export class HealthModule {}
