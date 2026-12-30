import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.cjs';
import { DatabaseModule } from '../database/database.module.cjs';
import { LiveGateway } from './live.gateway.cjs';
import { LiveRooms } from './live.rooms.cjs';

@Module({
  imports: [AuthModule, DatabaseModule],
  providers: [LiveRooms, LiveGateway],
})
export class RealtimeModule {}
