import {
  BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.cjs';
import {
  audit, hashPassword, lockUser, publicFields, revokeSessions, validPassword, type Identity,
} from '../auth/security.cjs';
import type { ListUsersDto, PasswordDto, RoleDto, StatusDto } from './users.dto.cjs';

@Injectable()
export class UsersService {
  constructor(private readonly db: PrismaService) {}

  updateProfile(id: string, displayName: string) {
    return this.db.$transaction(async tx => {
      const profile = await tx.user.update({
        where: { id }, data: { displayName }, select: publicFields,
      });
      await audit(tx, 'PROFILE_UPDATED', id);
      return profile;
    });
  }

  async changePassword(id: string, { currentPassword, newPassword }: PasswordDto) {
    const { passwordHash } = await this.db.user.findUniqueOrThrow({
      where: { id }, select: { passwordHash: true },
    });
    if (!passwordHash || !await validPassword(passwordHash, currentPassword)) {
      await audit(this.db, 'PASSWORD_CHANGE_FAILED', id);
      throw new UnauthorizedException();
    }
    if (currentPassword === newPassword) throw new BadRequestException();
    const replacement = await hashPassword(newPassword);
    await this.db.$transaction(async tx => {
      const changed = await tx.user.updateMany({
        where: { id, passwordHash, status: 'ACTIVE' }, data: { passwordHash: replacement },
      });
      if (!changed.count) throw new UnauthorizedException();
      await revokeSessions(tx, id);
      await audit(tx, 'PASSWORD_CHANGED', id);
    });
    this.db.commits.next({ kind: 'session', userId: id });
  }

  async list({ page, limit, search, role, status }: ListUsersDto) {
    const term = search?.trim().replace(/[\\%_]/g, '\\$&');
    const where: Prisma.UserWhereInput = {
      role, status,
      ...(term && { OR: [{ displayName: { contains: term } }, { email: { contains: term } }] }),
    };
    const [items, total] = await this.db.$transaction([
      this.db.user.findMany({
        where, select: publicFields, skip: (page - 1) * limit, take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
      this.db.user.count({ where }),
    ]);
    return { items, total, page, limit };
  }

  async find(id: string) {
    const user = await this.db.user.findUnique({ where: { id }, select: publicFields });
    if (!user) throw new NotFoundException();
    return user;
  }

  async changeAccess(actor: Identity, id: string, change: StatusDto | RoleDto) {
    if (actor.user.id === id.toLowerCase()) throw new ForbiddenException();
    const result = await this.db.$transaction(async tx => {
      // Lock in stable order and recheck authority before a privileged mutation.
      for (const key of [actor.user.id, id.toLowerCase()].sort()) await lockUser(tx, key);
      const admin = await tx.userSession.findFirst({
        where: { id: actor.sessionId, userId: actor.user.id, revokedAt: null,
          expiresAt: { gt: new Date() }, user: { role: 'ADMIN', status: 'ACTIVE' } },
        select: { id: true },
      });
      if (!admin) throw new ForbiddenException();
      const target = await tx.user.findUnique({ where: { id }, select: publicFields });
      if (!target) throw new NotFoundException();
      const data = 'role' in change ? { role: change.role } : { status: change.status };
      if ('role' in change ? target.role === change.role : target.status === change.status) return target;
      const updated = await tx.user.update({ where: { id }, data, select: publicFields });
      await revokeSessions(tx, id);
      const action = 'role' in change ? 'ROLE_' + change.role : 'STATUS_' + change.status;
      await audit(tx, action, actor.user.id, target.id);
      return updated;
    });
    this.db.commits.next({ kind: 'session', userId: result.id });
    return result;
  }
}
