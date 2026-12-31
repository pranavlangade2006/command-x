import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { Simulation } from '@prisma/client';
import { audit, type Identity } from '../auth/security.cjs';
import { lockTeams, mutate, paging, required, type PageQuery, type Tx } from '../common/management.cjs';
import { PrismaService } from '../database/prisma.service.cjs';
import { visibility } from '../exercises/exercises.service.cjs';
import { expired } from '../exercises/timer.cjs';
import { feed, inWindow, logEvent, plan, projection, SimulationEngine } from './simulation.engine.cjs';
import type { ReportDto, UpdateSimulationDto } from './simulation.dto.cjs';

function scope(actor: Identity, id: string) {
  return { id, ...visibility(actor), instructorId: actor.user.role === 'INSTRUCTOR' ? actor.user.id : undefined };
}

function date(value: string | null | undefined, prior?: Date | null) {
  if (value === undefined) return prior ?? null;
  if (value === null) return null;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime()) || parsed.getUTCFullYear() < 1000 || parsed.getUTCFullYear() > 9999) {
    throw new BadRequestException();
  }
  return parsed;
}

function settings(dto: UpdateSimulationDto, prior: Simulation | null) {
  const startsAt = date(dto.startsAt, prior?.startsAt);
  const endsAt = date(dto.endsAt, prior?.endsAt);
  const type = dto.type ?? prior?.type;
  const sources = dto.sources ?? prior?.sources as string[];
  const delayMs = dto.delayMs ?? prior?.delayMs ?? 0;
  const missingProbability = dto.missingProbability ?? prior?.missingProbability ?? 0;
  const enabled = dto.enabled ?? prior?.enabled ?? false;
  if (!type || !sources || (endsAt && startsAt && endsAt <= startsAt) ||
    (type === 'DELAYED' && !delayMs) || (type === 'UNAVAILABLE' && !endsAt)) throw new BadRequestException();
  return { startsAt, endsAt, type, sources, delayMs, missingProbability, enabled };
}

@Injectable()
export class SimulationService {
  constructor(private readonly db: PrismaService, private readonly engine: SimulationEngine) {}

  private async locked(tx: Tx, actor: Identity, id: string) {
    const hint = required(await tx.exercise.findFirst({ where: scope(actor, id),
      select: { teamId: true, additionalTeams: { select: { teamId: true } } } }));
    await lockTeams(tx, [hint.teamId, ...hint.additionalTeams.map(t => t.teamId)]);
    await tx.$queryRaw`SELECT id FROM Exercise WHERE id = ${id} FOR UPDATE`;
    const row = required(await tx.exercise.findFirst({ where: scope(actor, id),
      select: { id: true, status: true, simulation: true, deadlineAt: true } }));
    if (row.status === 'CANCELLED' || row.status === 'COMPLETED' || expired(row)) throw new ConflictException();
    return row;
  }

  configure(actor: Identity, id: string, action: 'create' | 'update' | 'enable' | 'disable' | 'restore',
    dto: UpdateSimulationDto = {}) {
    return mutate(this.db, actor, async (tx, publish) => {
      const { id: exerciseId, status, simulation } = await this.locked(tx, actor, id);
      if (action === 'create' && simulation) throw new ConflictException();
      if (action !== 'create') required(simulation);
      if (action === 'update' && !Object.values(dto).some(v => v !== undefined)) throw new BadRequestException();
      if (action === 'restore' && status !== 'RUNNING') throw new ConflictException();
      const now = this.engine.now();
      const data = settings(dto, simulation);
      if (action === 'enable') data.enabled = true;
      if (action === 'disable' || action === 'restore') data.enabled = false;
      const config = simulation
        ? await tx.simulation.update({ where: { exerciseId }, data })
        : await tx.simulation.create({ data: { exerciseId, ...data, pausedAt: status === 'PAUSED' ? now : null } });
      if (action === 'restore') {
        // Clear simulated holds without releasing an instructor's scheduled copy early.
        await tx.$executeRaw`UPDATE InformationReport SET scheduledAt = GREATEST(issuedAt, ${now}), updatedAt = ${now}
          WHERE exerciseId = ${exerciseId} AND deliveryStatus = 'PENDING'`;
      }
      await logEvent(tx, exerciseId, action.toUpperCase(), now, {
        ...data, startsAt: data.startsAt?.toISOString() ?? null, endsAt: data.endsAt?.toISOString() ?? null,
        actorId: actor.user.id,
      });
      await audit(tx, 'SIMULATION_' + action.toUpperCase(), actor.user.id, exerciseId, 'Exercise');
      return this.engine.reconcile(tx, publish, config, status, now, action === 'restore' ? 'restored' : 'updated');
    });
  }

  async state(actor: Identity, id: string) {
    const row = required(await this.db.exercise.findFirst({ where: scope(actor, id),
      select: { id: true, status: true, simulation: true } }));
    const now = this.engine.now();
    const status = feed(row.simulation, row.status, now);
    const configuration = row.simulation && { ...row.simulation, active: inWindow(row.simulation, row.status, now) };
    return { exerciseId: row.id, status, ...(actor.user.role !== 'TRAINEE' && { configuration }) };
  }

  createReport(actor: Identity, id: string, dto: ReportDto) {
    return mutate(this.db, actor, async (tx, publish) => {
      const { id: exerciseId, status, simulation, deadlineAt } = await this.locked(tx, actor, id);
      if (status !== 'RUNNING') throw new ConflictException();
      const input = {
        exerciseId, recipientId: dto.recipientId.toLowerCase(), requestId: dto.requestId.toLowerCase(),
        title: dto.title, source: dto.source, content: dto.content,
        alternative: dto.alternative ?? null, reliability: dto.reliability ?? 'MEDIUM',
      } as const;
      const release = date(dto.releaseAt);
      const existing = await tx.informationReport.findUnique({
        where: { exerciseId_requestId: { exerciseId, requestId: input.requestId } },
      });
      if (existing) {
        if ((release ?? existing.createdAt).getTime() !== existing.issuedAt.getTime()) throw new ConflictException();
        if (Object.entries(input).some(([k, v]) => existing[k as keyof typeof input] !== v)) throw new ConflictException();
        return existing;
      }
      required(await tx.exerciseParticipant.findFirst({ where: {
        exerciseId, userId: input.recipientId, status: { in: ['ASSIGNED', 'JOINED'] },
        user: { role: 'TRAINEE', status: 'ACTIVE' },
      } }));
      const now = this.engine.now();
      if (release && release <= now) throw new BadRequestException();
      if (simulation) await this.engine.reconcile(tx, publish, simulation, status, now);
      const decision = plan(simulation, dto, now, this.engine.sample());
      if (release && release > decision.scheduledAt) decision.scheduledAt = release;
      const row = await tx.informationReport.create({ data: { ...input, ...decision, issuedAt: release ?? now, createdAt: now } });
      const event = await logEvent(tx, exerciseId, 'REPORT', now, {
        reportId: row.id, recipientId: input.recipientId, actorId: actor.user.id, ...decision,
        scheduledAt: decision.scheduledAt.toISOString(), releaseAt: release?.toISOString() ?? null,
      });
      await audit(tx, 'SIMULATION_REPORT', actor.user.id, row.id, 'InformationReport');
      if (expired({ deadlineAt })) throw new ConflictException();
      if (decision.deliveryStatus === 'PENDING' && decision.scheduledAt <= now) {
        await this.engine.deliver(tx, publish, row, this.engine.now());
        return tx.informationReport.findUniqueOrThrow({ where: { id: row.id } });
      }
      publish({ kind: 'monitor', exerciseId, eventId: event.id, timestamp: now.toISOString() });
      return row;
    });
  }

  async reports(actor: Identity, id: string, page: PageQuery) {
    const trainee = actor.user.role === 'TRAINEE';
    const exercise = required(await this.db.exercise.findFirst({ where: scope(actor, id),
      select: { informationReports: {
        ...paging(page), orderBy: [trainee ? { deliveredAt: 'desc' } : { createdAt: 'desc' }, { id: 'desc' }],
        where: trainee ? { recipientId: actor.user.id, deliveryStatus: 'DELIVERED', delivery: { isNot: null } }
          : { recipientId: { not: null } },
        include: { delivery: { select: { message: true } } },
      } },
    }));
    return trainee ? exercise.informationReports.map(r => projection(r, r.delivery!.message)) : exercise.informationReports;
  }

  async history(actor: Identity, id: string, page: PageQuery) {
    const row = required(await this.db.exercise.findFirst({ where: scope(actor, id), select: { events: {
      ...paging(page), where: { type: { startsWith: 'SIM_' } },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], select: { id: true, type: true, occurredAt: true, payload: true },
    } } }));
    return row.events;
  }
}
