import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import type { Identity } from '../auth/security.cjs';
import type { Change, Publish } from '../database/changes.cjs';
import type { PrismaService } from '../database/prisma.service.cjs';

export type Tx = Prisma.TransactionClient;
export const person = { id: true, displayName: true } as const;
export const manager = ['ADMIN', 'INSTRUCTOR'] as const;
export const code = () => randomBytes(12).toString('hex').toUpperCase();
export const optional = () => ValidateIf((_, value) => value !== undefined);
export const trim = () => Transform(({ value }) => typeof value === 'string' ? value.trim() : value);

export class PageQuery {
  @ApiPropertyOptional({ default: 1 })
  @Type(() => Number) @IsInt() @Min(1) @Max(1000000)
  page = 1;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @Type(() => Number) @IsInt() @Min(1) @Max(100)
  limit = 20;

  @ApiPropertyOptional()
  @IsOptional() @IsString() @MaxLength(100)
  search?: string;
}

export class JoinDto {
  @ApiProperty({ description: 'A team invitation or exercise code' })
  @trim() @Matches(/^[a-f0-9]{24}$/i)
  code!: string;
}

export function term(search?: string) {
  return search?.trim().replace(/[\\%_]/g, '\\$&') || undefined;
}

export function paging({ page, limit }: PageQuery) {
  return { skip: (page - 1) * limit, take: limit };
}

export function managedTeams({ user }: Identity): Prisma.TeamWhereInput {
  if (user.role === 'ADMIN') return {};
  if (user.role === 'INSTRUCTOR') return { OR: [{ ownerId: user.id }, { instructorId: user.id }] };
  throw new ForbiddenException();
}

export function visibleTeams(actor: Identity): Prisma.TeamWhereInput {
  return actor.user.role === 'TRAINEE'
    ? { members: { some: { userId: actor.user.id, leftAt: null } }, status: { not: 'ARCHIVED' } }
    : managedTeams(actor);
}

export function involved(ids: string[]): Prisma.ExerciseWhereInput {
  return { OR: [{ teamId: { in: ids } }, { additionalTeams: { some: { teamId: { in: ids } } } }] };
}

export function required<T>(value: T | null | undefined): T {
  if (value == null) throw new NotFoundException();
  return value;
}

export function assertChange(input: object) {
  if (Object.values(input).every(v => v === undefined)) throw new BadRequestException();
}

// All roster and lifecycle writers take team locks in the same order before exercise locks.
export async function lockTeams(tx: Tx, ids: string[]) {
  for (const id of [...ids].sort()) await tx.$queryRaw`SELECT id FROM Team WHERE id = ${id} FOR UPDATE`;
}

export async function mutate<T>(db: PrismaService, actor: Identity, work: (tx: Tx, publish: Publish) => Promise<T>) {
  try {
    const pending: Change[] = [];
    const result = await db.$transaction(async tx => {
      const authorized = await tx.userSession.count({ where: {
        id: actor.sessionId, userId: actor.user.id, revokedAt: null, expiresAt: { gt: new Date() },
        user: { role: actor.user.role, status: 'ACTIVE' },
      } });
      if (!authorized) throw new ForbiddenException();
      return work(tx, change => pending.push(change));
    }, { isolationLevel: 'ReadCommitted', timeout: 10000 });
    // Publish only after Prisma confirms the commit. A rollback discards the queue.
    for (const change of pending) db.commits.next(change);
    return result;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
      throw new ConflictException();
    }
    throw error;
  }
}
