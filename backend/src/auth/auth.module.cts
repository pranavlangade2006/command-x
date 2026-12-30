import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DatabaseModule } from '../database/database.module.cjs';
import { AuthenticationGuard, CsrfGuard, RoleGuard } from './access.cjs';
import { AuthController } from './auth.controller.cjs';
import { AuthService } from './auth.service.cjs';
import { Sessions } from './sessions.cjs';
import { Tokens } from './tokens.cjs';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController],
  providers: [
    AuthService, Tokens, Sessions,
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: AuthenticationGuard },
    { provide: APP_GUARD, useClass: RoleGuard },
  ],
  exports: [Tokens, Sessions],
})
export class AuthModule {}
