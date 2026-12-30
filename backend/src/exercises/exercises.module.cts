import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module.cjs';
import { CommunicationsModule } from '../communications/communications.module.cjs';
import { ExercisesController } from './exercises.controller.cjs';
import { ExercisesService } from './exercises.service.cjs';

@Module({
  imports: [DatabaseModule, CommunicationsModule],
  controllers: [ExercisesController],
  providers: [ExercisesService],
})
export class ExercisesModule {}
