import { createHash, createHmac, randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sign, verify } from 'jsonwebtoken';
import type { Response } from 'express';
import type { Environment } from '../config/environment.cjs';

type Kind = 'access' | 'refresh';
const issuer = 'command-x';

export function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

@Injectable()
export class Tokens {
  constructor(private readonly config: ConfigService<Environment, true>) {}

  private key(kind: Kind) {
    return createHmac('sha256', this.config.get('JWT_SECRET', { infer: true }))
      .update(issuer + '/' + kind).digest();
  }

  read(kind: Kind, raw?: string) {
    if (typeof raw === 'string') {
      try {
        const claims = verify(raw, this.key(kind), { algorithms: ['HS256'], issuer, audience: kind });
        if (typeof claims !== 'string' && typeof claims.sub === 'string' &&
            typeof claims.sid === 'string' && typeof claims.exp === 'number') {
          return { userId: claims.sub, sessionId: claims.sid as string, expiresAt: claims.exp * 1000 };
        }
      } catch {
        // All invalid, expired and malformed cookies share the same response.
      }
    }
    throw new UnauthorizedException();
  }

  issue(userId: string, sessionId: string, expiresAt = new Date(
    Date.now() + this.config.get('REFRESH_TTL_SECONDS', { infer: true }) * 1000,
  )) {
    const accessEnd = Math.min(expiresAt.getTime(),
      Date.now() + this.config.get('ACCESS_TTL_SECONDS', { infer: true }) * 1000);
    const mint = (kind: Kind, end: number) => sign(
      { sid: sessionId, exp: Math.floor(end / 1000) }, this.key(kind),
      { algorithm: 'HS256', subject: userId, issuer, audience: kind, jwtid: randomUUID() },
    );
    const refresh = mint('refresh', expiresAt.getTime());
    return { access: mint('access', accessEnd), refresh, expiresAt, accessEnd, tokenHash: digest(refresh) };
  }

  private options(kind: Kind) {
    return {
      httpOnly: true, sameSite: 'strict' as const,
      secure: this.config.get('NODE_ENV') === 'production',
      path: kind === 'access' ? '/' : '/api/v1/auth',
    };
  }

  set(res: Response, pair: ReturnType<Tokens['issue']>) {
    res.cookie('cx_access', pair.access, { ...this.options('access'), expires: new Date(pair.accessEnd) });
    res.cookie('cx_refresh', pair.refresh, { ...this.options('refresh'), expires: pair.expiresAt });
  }

  clear(res: Response) {
    res.clearCookie('cx_access', this.options('access'));
    res.clearCookie('cx_refresh', this.options('refresh'));
  }
}
