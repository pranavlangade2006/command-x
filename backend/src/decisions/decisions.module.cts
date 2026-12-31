import { Module } from '@nestjs/common';

import { DatabaseModule } from '../database/database.module.cjs';
import { DecisionsController } from './decisions.controller.cjs';
import { DecisionsService } from './decisions.service.cjs';

@Module({ imports: [DatabaseModule], controllers: [DecisionsController], providers: [DecisionsService] })
export class DecisionsModule {}
