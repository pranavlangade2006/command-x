import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ExerciseStatus, Prisma } from '@prisma/client';
import { audit, lockUser, type Identity } from '../auth/security.cjs';
import { digest } from '../auth/tokens.cjs';
import {
  code, involved, lockTeams, managedTeams, mutate, paging, person, required, type Tx,
} from '../common/management.cjs';
import type { Change, Publish } from '../database/changes.cjs';
import { duration, expired, timer } from './timer.cjs';
import { PrismaService } from '../database/prisma.service.cjs';
import { SimulationEngine } from '../communications/simulation.engine.cjs';
import { snapshot } from '../scenarios/scenarios.service.cjs';
import type { CreateExerciseDto, ExerciseQuery, UpdateExerciseDto } from './exercises.dto.cjs';

const transitions = {
  start:    { from: ['SCHEDULED'], to: 'RUNNING' },
  pause:    { from: ['RUNNING'], to: 'PAUSED' },
  resume:   { from: ['PAUSED'], to: 'RUNNING' },
  complete: { from: ['RUNNING', 'PAUSED'], to: 'COMPLETED' },
  cancel:   { from: ['DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED'], to: 'CANCELLED' },
} satisfies Record<string, { from: ExerciseStatus[]; to: ExerciseStatus }>;
export type Action = keyof typeof transitions;
const active = { status: { not: 'WITHDRAWN' as const } };
const include = {
  additionalTeams: { select: { teamId: true } },
  _count: { select: { participants: { where: active } } },
};
type Row = Prisma.ExerciseGetPayload<{ include: typeof include }>;

export function visibility(actor: Identity): Prisma.ExerciseWhereInput {
  if (actor.user.role === 'ADMIN') return {};
  if (actor.user.role === 'TRAINEE') {
    return { status: { not: 'DRAFT' }, participants: { some: { userId: actor.user.id, ...active } } };
  }
  const scope = managedTeams(actor);
  return { team: scope, additionalTeams: { every: { team: scope } } };
}

function teams(row: Pick<Row, 'teamId' | 'additionalTeams'>) {
  return [row.teamId, ...row.additionalTeams.map(t => t.teamId)];
}

function details(row: Row, actor: Identity | null) {
  const trainee = !actor || actor.user.role === 'TRAINEE';
  return {
    id: row.id, status: row.status, version: row.version, scenario: row.scenarioSnapshot, durationSeconds: duration(row),
    scheduledAt: row.scheduledAt, startedAt: row.startedAt, endedAt: row.endedAt,
    cancelledAt: row.cancelledAt, createdAt: row.createdAt, updatedAt: row.updatedAt,
    participantCount: row._count.participants,
    ...(!trainee && { teamId: row.teamId, teamIds: teams(row), instructorId: row.instructorId, joinCode: row.joinCode }),
  };
}

async function record(tx: Tx, publish: Publish, row: Row, actor: Identity | null, type: string) {
  const actorId = actor?.user.id ?? null;
  const event = await tx.exerciseEvent.create({ data: {
    exerciseId: row.id, type, sequence: row.version,
    occurredAt: !actor ? row.endedAt! : new Date(),
    payload: { actorId, status: row.status, participantCount: row._count.participants,
      ...(actor ? {} : { expired: true }) },
  } });
  publish({ kind: 'exercise', event });
  await audit(tx, actor ? 'EXERCISE_' + type : 'TIMER_EXPIRED', actorId, row.id, 'Exercise');
  return details(row, actor);
}

function scheduled(value?: string) {
  if (!value) return undefined;
  const date = new Date(value);
  if (date.getTime() <= Date.now()) throw new BadRequestException();
  return date;
}

async function eligible(tx: Tx, teamIds: string[], userIds: string[], capacity: number) {
  if (userIds.length > capacity) throw new ConflictException();
  if (!userIds.length) return;
  const count = await tx.user.count({ where: {
    id: { in: userIds }, role: 'TRAINEE', status: 'ACTIVE',
    memberships: { some: { teamId: { in: teamIds }, leftAt: null } },
  } });
  if (count !== userIds.length) throw new ForbiddenException();
}

async function checkBusy(tx: Tx, ids: string[], exerciseId: string) {
  for (const userId of [...ids].sort()) await lockUser(tx, userId);
  if (await tx.exerciseParticipant.count({ where: {
    ...active, userId: { in: ids }, exerciseId: { not: exerciseId },
    exercise: { status: { in: ['RUNNING', 'PAUSED'] } },
  } })) throw new ConflictException();
}

@Injectable()
export class ExercisesService {
  constructor(private readonly db: PrismaService, private readonly simulation: SimulationEngine) {}
  private sweep?: Promise<void>;
  private interval?: NodeJS.Timeout;

  onModuleInit() {
    this.interval = setInterval(() => {
      if (!this.sweep) this.sweep = this.expireDue()
        .catch(() => Logger.warn('Timer sweep unavailable. Will retry.', 'Exercises'))
        .finally(() => { this.sweep = undefined; });
    }, 1000);
    this.interval.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.interval);
    await this.sweep;
  }

  async expireDue() {
    const due = await this.db.exercise.findMany({
      where: { status: 'RUNNING', deadlineAt: { lte: new Date() } },
      select: { id: true }, orderBy: { deadlineAt: 'asc' }, take: 100,
    });
    for (const { id } of due) {
      const changes: Change[] = [];
      try {
        await this.db.$transaction(async tx => {
          const row = await this.locked(tx, null, id);
          if (row.status !== 'RUNNING' || !expired(row)) return;
          await this.finish(tx, change => changes.push(change), row, null, row.deadlineAt!);
        }, { isolationLevel: 'ReadCommitted', timeout: 10000 });
        for (const change of changes) this.db.commits.next(change);
      } catch {
        Logger.warn('Could not finalize an exercise. Will retry.', 'Exercises');
      }
    }
  }

  async list(actor: Identity, query: ExerciseQuery) {
    const { page, limit, status, teamId } = query;
    if (actor.user.role === 'TRAINEE' && teamId) throw new ForbiddenException();
    const where: Prisma.ExerciseWhereInput = { AND: [
      visibility(actor), { status }, teamId ? involved([teamId]) : {},
      query.search ? { scenarioSnapshot: { path: '$.title', string_contains: query.search } } : {},
    ] };
    const [rows, total] = await this.db.$transaction([
      this.db.exercise.findMany({ where, include, ...paging(query), orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }] }),
      this.db.exercise.count({ where }),
    ]);
    return { items: rows.map(row => details(row, actor)), total, page, limit };
  }

  async find(actor: Identity, id: string) {
    return details(required(await this.db.exercise.findFirst({ where: { id, ...visibility(actor) }, include })), actor);
  }

  async participants(actor: Identity, id: string) {
    const self = actor.user.role === 'TRAINEE' ? actor.user.id : undefined;
    const row = required(await this.db.exercise.findFirst({
      where: { id, ...visibility(actor) },
      select: { participants: { where: { ...active, userId: self }, orderBy: { createdAt: 'asc' },
        select: { user: { select: person }, status: true, joinedAt: true } } },
    }));
    return row.participants.map(({ user, ...fields }) => ({ ...user, ...fields }));
  }

  async history(actor: Identity, id: string) {
    const row = required(await this.db.exercise.findFirst({
      where: { id, ...visibility(actor) },
      select: { events: {
        where: { NOT: [{ type: { startsWith: 'SIM_' } }, { type: 'DECISION' }] },
        orderBy: [{ sequence: 'asc' }, { occurredAt: 'asc' }, { id: 'asc' }],
        select: { type: true, sequence: true, occurredAt: true, payload: actor.user.role !== 'TRAINEE' },
      } },
    }));
    return row.events;
  }

  create(actor: Identity, dto: CreateExerciseDto) {
    return mutate(this.db, actor, async (tx, publish) => {
      const ids = [dto.teamId, ...(dto.additionalTeamIds ?? [])].map(id => id.toLowerCase());
      if (new Set(ids).size !== ids.length) throw new BadRequestException();
      await lockTeams(tx, ids);
      const count = await tx.team.count({ where: {
        ...managedTeams(actor), id: { in: ids }, status: { not: 'ARCHIVED' },
      } });
      if (count !== ids.length) throw new ForbiddenException();
      const requestKey = dto.requestId ? digest(actor.user.id + '/' + dto.requestId) : null;
      if (requestKey) {
        const existing = await tx.exercise.findUnique({ where: { requestKey }, include });
        if (existing) {
          if (existing.scenarioId !== dto.scenarioId || teams(existing).sort().join() !== [...ids].sort().join()) {
            throw new ConflictException();
          }
          return details(existing, actor);
        }
      }
      await tx.$queryRaw`SELECT id FROM Scenario WHERE id = ${dto.scenarioId} FOR UPDATE`;
      const scenario = required(await tx.scenario.findFirst({ where: { id: dto.scenarioId, status: 'PUBLISHED' } }));
      const participants = dto.participantIds ?? [];
      await eligible(tx, ids, participants, scenario.capacity);
      const scheduledAt = scheduled(dto.scheduledAt);
      const row = await tx.exercise.create({ data: {
        scenarioId: scenario.id, scenarioSnapshot: snapshot(scenario), teamId: dto.teamId,
        durationSeconds: dto.durationSeconds ?? scenario.durationMinutes * 60,
        instructorId: actor.user.id, joinCode: code(), requestKey,
        additionalTeams: { create: ids.slice(1).map(teamId => ({ teamId })) },
        status: scheduledAt ? 'SCHEDULED' : 'DRAFT', scheduledAt,
        participants: { create: participants.map(userId => ({ userId })) },
      }, include });
      return record(tx, publish, row, actor, 'CREATED');
    });
  }

  // The team set and scenario snapshot are fixed at creation. Reread after acquiring locks.
  private async locked(tx: Tx, actor: Identity | null, id: string, joining = false) {
    const hint = required(await tx.exercise.findUnique({ where: { id },
      select: { teamId: true, additionalTeams: { select: { teamId: true } } } }));
    await lockTeams(tx, teams(hint));
    await tx.$queryRaw`SELECT id FROM Exercise WHERE id = ${id} FOR UPDATE`;
    const row = required(await tx.exercise.findFirst({
      where: { id, ...(joining || !actor ? {} : visibility(actor)) }, include,
    }));
    if (actor && (['COMPLETED', 'CANCELLED'].includes(row.status) || expired(row))) throw new ConflictException();
    return row;
  }

  private async save(tx: Tx, publish: Publish, row: Row, actor: Identity | null, type: string, data: Prisma.ExerciseUpdateInput = {}) {
    const result = await tx.exercise.update({
      where: { id: row.id }, data: { ...data, version: { increment: 1 } }, include,
    });
    return record(tx, publish, result, actor, type);
  }

  configure(actor: Identity, id: string, dto: UpdateExerciseDto) {
    return mutate(this.db, actor, async (tx, publish) => {
      const row = await this.locked(tx, actor, id);
      if (!['DRAFT', 'SCHEDULED'].includes(row.status) || dto.version !== row.version) throw new ConflictException();
      if (!dto.participantIds && !dto.scheduledAt && !dto.durationSeconds) throw new BadRequestException();
      const scheduledAt = scheduled(dto.scheduledAt);
      if (dto.participantIds) {
        const ids = dto.participantIds;
        await eligible(tx, teams(row), ids, (row.scenarioSnapshot as { capacity: number }).capacity);
        await tx.exerciseParticipant.updateMany({
          where: { exerciseId: id, ...active, userId: { notIn: ids } },
          data: { status: 'WITHDRAWN', leftAt: new Date() },
        });
        const prior = await tx.exerciseParticipant.findMany({ where: { exerciseId: id }, select: { userId: true } });
        const added = ids.filter(uid => !prior.some(p => p.userId === uid));
        if (added.length) await tx.exerciseParticipant.createMany({
          data: added.map(userId => ({ exerciseId: id, userId })),
        });
        await tx.exerciseParticipant.updateMany({
          where: { exerciseId: id, userId: { in: ids }, status: 'WITHDRAWN' },
          data: { status: 'ASSIGNED', leftAt: null, joinedAt: null },
        });
      }
      return this.save(tx, publish, row, actor, 'CONFIGURED', {
        scheduledAt, durationSeconds: dto.durationSeconds, status: scheduledAt ? 'SCHEDULED' : row.status,
      });
    });
  }

  join(actor: Identity, value: string) {
    return mutate(this.db, actor, async (tx, publish) => {
      const { id } = required(await tx.exercise.findUnique({
        where: { joinCode: value.toUpperCase() }, select: { id: true },
      }));
      const row = await this.locked(tx, actor, id, true);
      if (!['SCHEDULED', 'RUNNING'].includes(row.status)) throw new ConflictException();
      const userId = actor.user.id;
      const capacity = (row.scenarioSnapshot as { capacity: number }).capacity;
      await eligible(tx, teams(row), [userId], capacity);
      const where = { exerciseId_userId: { exerciseId: id, userId } };
      const member = await tx.exerciseParticipant.findUnique({ where });
      if (member?.status === 'JOINED') return details(row, actor);
      if (member?.status !== 'ASSIGNED' && row._count.participants >= capacity) throw new ConflictException();
      if (row.status === 'RUNNING') await checkBusy(tx, [userId], id);
      const data = { status: 'JOINED' as const, joinedAt: new Date(), leftAt: null };
      await tx.exerciseParticipant.upsert({ where, create: { ...data, exerciseId: id, userId }, update: data });
      return this.save(tx, publish, row, actor, 'JOINED');
    });
  }

  leave(actor: Identity, id: string) {
    return mutate(this.db, actor, async (tx, publish) => {
      const row = await this.locked(tx, actor, id);
      await tx.exerciseParticipant.update({
        where: { exerciseId_userId: { exerciseId: id, userId: actor.user.id } },
        data: { status: 'WITHDRAWN', leftAt: new Date() },
      });
      await this.simulation.cancel(tx, row.id, this.simulation.now(), publish, actor.user.id);
      await this.save(tx, publish, row, actor, 'LEFT');
      return { id };
    });
  }

  private async finish(tx: Tx, publish: Publish, row: Row, actor: Identity | null, endedAt: Date) {
    await tx.exerciseParticipant.updateMany({ where: { exerciseId: row.id, ...active }, data: { status: 'FINISHED' } });
    const result = await this.save(tx, publish, row, actor, 'COMPLETED', {
      status: 'COMPLETED', endedAt, deadlineAt: null, remainingMs: timer(row, endedAt.getTime()).remainingMs,
    });
    await this.simulation.transition(tx, publish, row.id, 'COMPLETED');
    return result;
  }

  transition(actor: Identity, id: string, action: Action, version?: number) {
    return mutate(this.db, actor, async (tx, publish) => {
      const row = await this.locked(tx, actor, id);
      const rule: { from: ExerciseStatus[]; to: ExerciseStatus } = transitions[action];
      if (!rule.from.includes(row.status) || (version !== undefined && version !== row.version)) {
        throw new ConflictException();
      }
      if (action === 'start' || action === 'resume') {
        const ids = teams(row);
        if (await tx.exercise.count({ where: {
          ...involved(ids), id: { not: id }, status: { in: ['RUNNING', 'PAUSED'] },
        } })) throw new ConflictException();
        const participants = await tx.exerciseParticipant.findMany({
          where: { exerciseId: id, ...active }, select: { userId: true },
        });
        const users = participants.map(p => p.userId);
        await checkBusy(tx, users, id);
        await eligible(tx, ids, users, (row.scenarioSnapshot as { capacity: number }).capacity);
      }
      const now = new Date();
      if (row.deadlineAt && row.deadlineAt <= now) throw new ConflictException();
      if (action === 'complete') return this.finish(tx, publish, row, actor, now);
      const { remainingMs, durationSeconds } = timer(row, now.getTime());
      const ticking = rule.to === 'RUNNING';
      const result = await this.save(tx, publish, row, actor, action === 'resume' ? 'RESUMED' : rule.to, {
        status: rule.to, startedAt: action === 'start' ? now : undefined,
        durationSeconds, remainingMs: ticking ? null : remainingMs,
        deadlineAt: ticking ? new Date(now.getTime() + remainingMs) : null,
        endedAt: action === 'cancel' && row.startedAt ? now : undefined,
        cancelledAt: action === 'cancel' ? now : undefined,
      });
      await this.simulation.transition(tx, publish, row.id, rule.to);
      return result;
    });
  }
}
