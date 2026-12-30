import {
  CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable,
  SetMetadata,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { ApiHeader } from '@nestjs/swagger';
import type { Role } from '@prisma/client';
import type { Request } from 'express';
import type { Identity } from './security.cjs';
import { Sessions } from './sessions.cjs';

type AuthRequest = Request & { identity: Identity };
const PUBLIC = Symbol('public');
const ROLES = Symbol('roles');
export const Public = () => SetMetadata(PUBLIC, true);
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);
export const Write = () => ApiHeader({
  name: 'X-Command-X', required: true, schema: { type: 'string', enum: ['1'] },
});
export const Current = createParamDecorator((_: unknown, ctx: ExecutionContext) =>
  ctx.switchToHttp().getRequest<AuthRequest>().identity);

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(ctx: ExecutionContext) {
    // WebSocket origin is enforced at the Engine.IO handshake.
    if (ctx.getType() === 'ws') return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
    return req.get('Origin') === this.config.get('FRONTEND_ORIGIN') && req.get('X-Command-X') === '1';
  }
}

@Injectable()
export class AuthenticationGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly sessions: Sessions) {}

  async canActivate(ctx: ExecutionContext) {
    if (ctx.getType() === 'ws') return !!ctx.switchToWs().getClient().data?.ticket;
    if (this.reflector.getAllAndOverride(PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest<AuthRequest>();
    req.identity = await this.sessions.resolve(this.sessions.ticket(req.cookies.cx_access));
    return true;
  }
}

@Injectable()
export class RoleGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext) {
    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    const identity: Identity = ctx.getType() === 'ws'
      ? ctx.switchToWs().getClient().data.actor
      : ctx.switchToHttp().getRequest<AuthRequest>().identity;
    if (roles && (!identity || !roles.includes(identity.user.role))) throw new ForbiddenException();
    return true;
  }
}
