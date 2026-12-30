import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module.cjs';
import { ScenariosController } from './scenarios.controller.cjs';
import { ScenariosService } from './scenarios.service.cjs';

@Module({
  imports: [DatabaseModule],
  controllers: [ScenariosController],
  providers: [ScenariosService],
})
export class ScenariosModule {}
