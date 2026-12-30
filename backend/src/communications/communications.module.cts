import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module.cjs';
import { SimulationController } from './simulation.controller.cjs';
import { SimulationEngine } from './simulation.engine.cjs';
import { SimulationService } from './simulation.service.cjs';

@Module({
  imports: [DatabaseModule],
  controllers: [SimulationController],
  providers: [SimulationService, SimulationEngine],
  exports: [SimulationEngine],
})
export class CommunicationsModule {}
