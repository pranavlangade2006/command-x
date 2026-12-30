import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module.cjs';
import { TeamsController } from './teams.controller.cjs';
import { TeamsService } from './teams.service.cjs';

@Module({
  imports: [DatabaseModule],
  controllers: [TeamsController],
  providers: [TeamsService],
})
export class TeamsModule {}
