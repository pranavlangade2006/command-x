import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.cjs';
import { Credentials, RegisterDto } from './auth.dto.cjs';
import {
  audit, dummyHash, hashPassword, lockUser, publicFields, revokeSessions, validPassword, type Identity,
} from './security.cjs';
import { digest, Tokens } from './tokens.cjs';

@Injectable()
export class AuthService {
  constructor(private readonly db: PrismaService, private readonly tokens: Tokens) {}

  async register({ displayName, email, password }: RegisterDto) {
    const passwordHash = await hashPassword(password);
    try {
      return await this.db.$transaction(async tx => {
        const user = await tx.user.create({
          data: { email, displayName, passwordHash, role: 'TRAINEE', status: 'ACTIVE' },
          select: publicFields,
        });
        await audit(tx, 'REGISTERED', user.id);
        return user;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException();
      }
      throw error;
    }
  }

  async login({ email, password }: Credentials) {
    const record = await this.db.user.findUnique({
      where: { email }, select: { id: true, passwordHash: true, status: true },
    });
    const matches = await validPassword(record?.passwordHash ?? await dummyHash(), password);
    if (!matches || !record?.passwordHash || record.status !== 'ACTIVE') {
      await audit(this.db, 'LOGIN_FAILED', record?.id ?? null);
      throw new UnauthorizedException();
    }
    return this.db.$transaction(async tx => {
      // Recheck after hashing under the same lock used by password and role changes.
      await lockUser(tx, record.id);
      const user = await tx.user.findFirst({
        where: { id: record.id, status: 'ACTIVE', passwordHash: record.passwordHash }, select: publicFields,
      });
      if (!user) throw new UnauthorizedException();
      const id = randomUUID();
      const pair = this.tokens.issue(user.id, id);
      await tx.userSession.create({ data: { id, userId: user.id, tokenHash: pair.tokenHash, expiresAt: pair.expiresAt } });
      await audit(tx, 'LOGIN', user.id, id, 'UserSession');
      return { user, pair };
    });
  }

  async refresh(raw: string) {
    const { userId, sessionId } = this.tokens.read('refresh', raw);
    const result = await this.db.$transaction(async tx => {
      await lockUser(tx, userId);
      const session = await tx.userSession.findFirst({
        where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { tokenHash: true, expiresAt: true, user: { select: publicFields } },
      });
      if (session?.user.status !== 'ACTIVE') return null;
      // Only a valid, signed refresh token for this session can trigger replay revocation.
      if (session.tokenHash !== digest(raw)) {
        await tx.userSession.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
        await audit(tx, 'REFRESH_REUSE', userId, sessionId, 'UserSession');
        return null;
      }
      const pair = this.tokens.issue(userId, sessionId, session.expiresAt);
      await tx.userSession.update({ where: { id: sessionId }, data: { tokenHash: pair.tokenHash } });
      await audit(tx, 'REFRESHED', userId, sessionId, 'UserSession');
      return { user: session.user, pair };
    });
    // Throw outside the transaction so reuse revocation commits.
    if (!result) {
      this.db.commits.next({ kind: 'session', userId });
      throw new UnauthorizedException();
    }
    return result;
  }

  async logout({ user, sessionId }: Identity, all: boolean) {
    await this.db.$transaction(async tx => {
      await lockUser(tx, user.id);
      if (all) {
        await revokeSessions(tx, user.id);
        await audit(tx, 'LOGOUT_ALL', user.id);
      } else {
        await tx.userSession.updateMany({
          where: { id: sessionId, userId: user.id, revokedAt: null }, data: { revokedAt: new Date() },
        });
        await audit(tx, 'LOGOUT', user.id, sessionId, 'UserSession');
      }
    });
    this.db.commits.next({ kind: 'session', userId: user.id });
  }
}
