import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.cjs';
import { DatabaseModule } from '../database/database.module.cjs';
import { UsersController } from './users.controller.cjs';
import { UsersService } from './users.service.cjs';

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [UsersController],
  providers: [UsersService],
})
export class UsersModule {}
