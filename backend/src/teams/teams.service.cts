import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { audit, type Identity } from '../auth/security.cjs';
import { digest } from '../auth/tokens.cjs';
import type { Publish } from '../database/changes.cjs';
import { PrismaService } from '../database/prisma.service.cjs';
import {
  assertChange, code, involved, lockTeams, managedTeams, mutate, paging, person, required,
  term, type Tx, visibleTeams,
} from '../common/management.cjs';
import type { MemberDto, TeamDto, TeamQuery, UpdateTeamDto } from './teams.dto.cjs';

const memberFilter = { leftAt: null };
const details = {
  instructor: { select: person },
  _count: { select: { members: { where: memberFilter } } },
};
const open = ['DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED'] as const;

@Injectable()
export class TeamsService {
  constructor(private readonly db: PrismaService) {}

  async list(actor: Identity, query: TeamQuery) {
    const { page, limit, status } = query;
    const where: Prisma.TeamWhereInput = {
      AND: [visibleTeams(actor), { status: status ?? { not: 'ARCHIVED' }, name: { contains: term(query.search) } }],
    };
    const members = { memberships: { some: { team: where, leftAt: null } } };
    const [items, total, memberCount, online] = await this.db.$transaction([
      this.db.team.findMany({ where, ...paging(query), orderBy: { name: 'asc' }, include: details }),
      this.db.team.count({ where }),
      this.db.user.count({ where: members }),
      this.db.user.count({ where: { ...members, status: 'ACTIVE',
        sessions: { some: { revokedAt: null, expiresAt: { gt: new Date() } } } } }),
    ]);
    return { items, total, page, limit, memberCount, online };
  }

  async find(actor: Identity, id: string) {
    const team = required(await this.db.team.findFirst({
      where: { id, ...visibleTeams(actor) },
      include: { ...details, members: {
        where: memberFilter, orderBy: { createdAt: 'asc' },
        select: { user: { select: { ...person, status: true, role: true } } },
      } },
    }));
    return { ...team, members: team.members.map(m => m.user) };
  }

  private async manager(tx: Tx, actor: Identity, id: string) {
    await lockTeams(tx, [id]);
    return required(await tx.team.findFirst({ where: { id, ...managedTeams(actor), status: { not: 'ARCHIVED' } } }));
  }

  private async instructor(tx: Tx, id?: string) {
    if (id && !await tx.user.count({ where: { id, role: 'INSTRUCTOR', status: 'ACTIVE' } })) {
      throw new BadRequestException();
    }
  }

  create(actor: Identity, dto: TeamDto) {
    return mutate(this.db, actor, async (tx, publish) => {
      await this.instructor(tx, dto.instructorId);
      const team = await tx.team.create({ data: {
        name: dto.name, ownerId: actor.user.id, status: dto.status,
        instructorId: dto.instructorId ?? (actor.user.role === 'INSTRUCTOR' ? actor.user.id : null),
      } });
      await audit(tx, 'TEAM_CREATED', actor.user.id, team.id, 'Team');
      publish({ kind: 'team', teamId: team.id });
      return team;
    });
  }

  update(actor: Identity, id: string, dto: UpdateTeamDto | { status: 'ARCHIVED' }) {
    assertChange(dto);
    return mutate(this.db, actor, async (tx, publish) => {
      const team = await this.manager(tx, actor, id);
      if ('instructorId' in dto && dto.instructorId !== undefined) {
        if (actor.user.role !== 'ADMIN' && actor.user.id !== team.ownerId) throw new ForbiddenException();
        await this.instructor(tx, dto.instructorId);
      }
      const archive = dto.status === 'ARCHIVED';
      if (archive && await tx.exercise.count({ where: { ...involved([id]), status: { in: [...open] } } })) {
        throw new ConflictException();
      }
      const result = await tx.team.update({ where: { id }, data: dto });
      await audit(tx, archive ? 'TEAM_ARCHIVED' : 'TEAM_UPDATED', actor.user.id, id, 'Team');
      publish({ kind: 'team', teamId: id });
      return result;
    });
  }

  invite(actor: Identity, id: string, minutes: number) {
    return mutate(this.db, actor, async tx => {
      await this.manager(tx, actor, id);
      const value = code();
      const expiresAt = new Date(Date.now() + minutes * 60000);
      await tx.teamInvitation.create({ data: {
        issuerId: actor.user.id, teamId: id, codeHash: digest(value), expiresAt,
      } });
      await audit(tx, 'TEAM_INVITED', actor.user.id, id, 'Team');
      return { code: value, expiresAt };
    });
  }

  private async enroll(tx: Tx, publish: Publish, actor: Identity, teamId: string, userId: string) {
    const where = { teamId_userId: { teamId, userId } };
    const previous = await tx.teamMember.findUnique({ where });
    if (previous && !previous.leftAt) throw new ConflictException();
    await tx.teamMember.upsert({ where, create: { teamId, userId }, update: { leftAt: null } });
    await audit(tx, 'TEAM_MEMBER_ADDED', actor.user.id, teamId + '/' + userId, 'TeamMember');
    publish({ kind: 'team', teamId });
    return { teamId, userId };
  }

  add(actor: Identity, id: string, dto: MemberDto) {
    if (!!dto.userId === !!dto.email) throw new BadRequestException();
    return mutate(this.db, actor, async (tx, publish) => {
      await this.manager(tx, actor, id);
      const user = required(await tx.user.findFirst({
        where: { id: dto.userId, email: dto.email, role: 'TRAINEE', status: 'ACTIVE' }, select: { id: true },
      }));
      return this.enroll(tx, publish, actor, id, user.id);
    });
  }

  join(actor: Identity, value: string) {
    return mutate(this.db, actor, async (tx, publish) => {
      const invite = required(await tx.teamInvitation.findUnique({ where: { codeHash: digest(value.toUpperCase()) } }));
      const { teamId } = invite;
      await lockTeams(tx, [teamId]);
      const issuer = await tx.user.findFirst({
        where: { id: invite.issuerId, status: 'ACTIVE', OR: [
          { role: 'ADMIN' }, { role: 'INSTRUCTOR', ownedTeams: { some: { id: teamId } } },
          { role: 'INSTRUCTOR', teachingTeams: { some: { id: teamId } } },
        ] }, select: { id: true },
      });
      if (!issuer) throw new ConflictException();
      const now = new Date();
      const used = await tx.teamInvitation.updateMany({
        where: { id: invite.id, usedAt: null, expiresAt: { gt: now }, team: { status: { not: 'ARCHIVED' } } },
        data: { usedAt: now },
      });
      if (!used.count) throw new ConflictException();
      return this.enroll(tx, publish, actor, teamId, actor.user.id);
    });
  }

  remove(actor: Identity, id: string, userId: string) {
    return mutate(this.db, actor, async (tx, publish) => {
      if (actor.user.role === 'TRAINEE') {
        if (userId !== actor.user.id) throw new ForbiddenException();
        await lockTeams(tx, [id]);
        required(await tx.team.findFirst({ where: { id, ...visibleTeams(actor) } }));
      } else {
        await this.manager(tx, actor, id);
      }
      const assigned = await tx.exercise.findMany({ where: {
        ...involved([id]), status: { in: [...open] },
        participants: { some: { userId, status: { not: 'WITHDRAWN' } } },
      }, select: { id: true, status: true }, orderBy: { id: 'asc' } });
      if (assigned.some(exercise => exercise.status !== 'DRAFT')) throw new ConflictException();
      // Drafts are hidden from trainees. Leaving a team also releases their draft reservations.
      for (const { id: exerciseId } of assigned) {
        await tx.exerciseParticipant.update({ where: { exerciseId_userId: { exerciseId, userId } },
          data: { status: 'WITHDRAWN', leftAt: new Date() } });
        const { version } = await tx.exercise.update({ where: { id: exerciseId },
          data: { version: { increment: 1 } }, select: { version: true } });
        const event = await tx.exerciseEvent.create({ data: { exerciseId, sequence: version, type: 'DRAFT_WITHDRAWAL',
          payload: { actorId: actor.user.id, userId } } });
        publish({ kind: 'exercise', event });
        await audit(tx, 'EXERCISE_DRAFT_WITHDRAWAL', actor.user.id, exerciseId, 'Exercise');
      }
      const changed = await tx.teamMember.updateMany({ where: { teamId: id, userId, leftAt: null },
        data: { leftAt: new Date() } });
      if (!changed.count) throw new NotFoundException();
      await audit(tx, 'TEAM_MEMBER_REMOVED', actor.user.id, id + '/' + userId, 'TeamMember');
      publish({ kind: 'team', teamId: id });
      return { teamId: id, userId };
    });
  }
}
