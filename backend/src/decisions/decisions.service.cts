import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { audit, type Identity } from '../auth/security.cjs';
import { lockTeams, mutate, person, required, type Tx } from '../common/management.cjs';
import { projection } from '../communications/simulation.engine.cjs';
import { PrismaService } from '../database/prisma.service.cjs';
import { visibility } from '../exercises/exercises.service.cjs';
import { timer } from '../exercises/timer.cjs';
import { meta } from '../realtime/live.types.cjs';
import type { DecisionDto, Filters } from './decisions.controller.cjs';

const fields = {
  id: true, exerciseId: true, userId: true, teamId: true, action: true, rationale: true,
  confidence: true, decidedAt: true, elapsedMs: true, ordinal: true, reports: true,
};
const orderBy: Prisma.DecisionOrderByWithRelationInput[] = [{ decidedAt: 'asc' }, { ordinal: 'asc' }, { id: 'asc' }];

async function scope(tx: Tx, actor: Identity, id: string) {
  const team = { select: { id: true, name: true } };
  const row = required(await tx.exercise.findFirst({
    where: { id, ...visibility(actor), instructorId: actor.user.role === 'INSTRUCTOR' ? actor.user.id : undefined },
    select: { team, additionalTeams: { select: { team }, orderBy: { teamId: 'asc' } } },
  }));
  return [row.team, ...row.additionalTeams.map(t => t.team)];
}

async function delivered(tx: Tx, exerciseId: string, recipientId?: string) {
  const rows = await tx.informationReport.findMany({
    where: { exerciseId, recipientId, deliveryStatus: 'DELIVERED', delivery: { isNot: null } },
    include: { delivery: { select: { message: true } } }, orderBy: [{ deliveredAt: 'asc' }, { id: 'asc' }],
  });
  return rows.map(r => projection(r, r.delivery!.message));
}

function matches(dto: DecisionDto, record: { action: string; rationale: string | null; confidence: number | null }) {
  return record.action === dto.action && record.rationale === dto.rationale && record.confidence === dto.confidence;
}

@Injectable()
export class DecisionsService {
  constructor(private readonly db: PrismaService) {}

  async clock(actor: Identity, id: string) {
    return timer(required(await this.db.exercise.findFirst({ where: { id, ...visibility(actor) } })));
  }

  async submit(actor: Identity, exerciseId: string, dto: DecisionDto) {
    const userId = actor.user.id;
    try {
      return await mutate(this.db, actor, async (tx, publish) => {
        const teams = await scope(tx, actor, exerciseId);
        const ids = teams.map(t => t.id);
        await lockTeams(tx, ids);
        await tx.$queryRaw`SELECT id FROM Exercise WHERE id = ${exerciseId} FOR UPDATE`;
        const row = required(await tx.exercise.findFirst({ where: { id: exerciseId, ...visibility(actor) } }));
        const where = { exerciseId, userId };
        const retry = await tx.decision.findUnique({
          where: { exerciseId_userId_requestId: { ...where, requestId: dto.requestId } }, select: fields,
        });
        if (retry) {
          if (!matches(dto, retry) || retry.ordinal !== dto.expectedCount + 1) throw new ConflictException();
          return retry;
        }
        if (row.status !== 'RUNNING') throw new ConflictException();
        const memberships = await tx.teamMember.findMany({
          where: { userId, teamId: { in: ids }, leftAt: null }, select: { teamId: true },
        });
        const teamId = required(ids.find(id => memberships.some(m => m.teamId === id)));
        const count = await tx.decision.count({ where });
        if (dto.expectedCount !== count) throw new ConflictException();
        const last = await tx.decision.findFirst({ where, orderBy: { ordinal: 'desc' }, select: {
          action: true, rationale: true, confidence: true,
        } });
        if (last && matches(dto, last)) throw new ConflictException();

        // Delivery, lifecycle and decisions share the exercise lock. Freeze only the recipient's delivered copies.
        const reports = await delivered(tx, exerciseId, userId);
        const decidedAt = new Date();
        const { elapsedMs, remainingMs } = timer(row, decidedAt.getTime());
        if (!remainingMs) throw new ConflictException();
        const { requestId, action, rationale, confidence } = dto;
        const decision = await tx.decision.create({ select: fields, data: {
          ...where, teamId, requestId, action, rationale, confidence, ordinal: count + 1, reports, elapsedMs, decidedAt,
        } });
        const event = await tx.exerciseEvent.create({ data: {
          exerciseId, type: 'DECISION', occurredAt: decidedAt, payload: { decisionId: decision.id, userId, teamId },
        } });
        await audit(tx, 'DECISION_SUBMITTED', userId, decision.id, 'Decision');
        publish({ kind: 'decision', userId, notice: {
          exerciseId, decisionId: decision.id, eventId: event.id, timestamp: decidedAt.toISOString(),
        } });
        return decision;
      });
    } catch (error) {
      if (error instanceof ConflictException) {
        this.db.commits.next({ kind: 'decision', userId, rejected: true, notice: { ...meta(), exerciseId } });
      }
      throw error;
    }
  }

  list(actor: Identity, exerciseId: string, filters: Filters) {
    const { participantId: userId, teamId, page = 1, limit = 20 } = filters;
    return this.db.$transaction(async tx => {
      const teams = await scope(tx, actor, exerciseId);
      if (teamId) required(teams.find(t => t.id === teamId));
      const where = { exerciseId, userId, teamId };
      if (!filters.page && !filters.limit) return tx.decision.findMany({ where, select: fields, orderBy });
      const items = await tx.decision.findMany({ where, select: fields, orderBy, skip: (page - 1) * limit, take: limit });
      return { items, total: await tx.decision.count({ where }), page, limit };
    });
  }

  monitoring(actor: Identity, exerciseId: string) {
    return this.db.$transaction(async tx => {
      const teams = await scope(tx, actor, exerciseId);
      const roster = await tx.exerciseParticipant.findMany({
        where: { exerciseId }, select: { status: true, user: { select: {
          ...person, memberships: { where: { teamId: { in: teams.map(t => t.id) }, leftAt: null }, select: { teamId: true } },
        } } }, orderBy: { user: { displayName: 'asc' } },
      });
      const decisions = await tx.decision.findMany({
        where: { exerciseId }, select: { ...fields, reports: false }, orderBy,
      });
      const totals = new Map<string, { teamId: string | null; submitted: number }>();
      for (const { userId, teamId } of decisions) {
        const entry = totals.get(userId) ?? { teamId, submitted: 0 };
        entry.submitted++;
        totals.set(userId, entry);
      }
      const participants = roster.map(({ user, status }) => {
        const total = totals.get(user.id);
        const teamId = total?.teamId ?? teams.find(t => user.memberships.some(m => m.teamId === t.id))?.id;
        return { id: user.id, displayName: user.displayName, status, teamId, submitted: total?.submitted ?? 0 };
      }).filter(p => p.status !== 'WITHDRAWN' || p.submitted);
      return { teams, participants, decisions, submitted: decisions.length,
        pending: participants.filter(p => !p.submitted).map(p => p.id) };
    });
  }

  timeline(actor: Identity, exerciseId: string) {
    return this.db.$transaction(async tx => {
      await scope(tx, actor, exerciseId);
      const decisions = await tx.decision.findMany({ where: { exerciseId }, select: fields });
      const byId = new Map(decisions.map(d => [d.id, d]));
      const copies = new Map((await delivered(tx, exerciseId)).map(r => [r.id, r]));
      const events = await tx.exerciseEvent.findMany({
        where: { exerciseId }, orderBy: [{ occurredAt: 'asc' }, { createdAt: 'asc' }, { sequence: 'asc' }, { id: 'asc' }],
      });
      return events.map(event => {
        const payload = event.payload as Prisma.JsonObject;
        if (event.type === 'DECISION') return { ...event, decision: byId.get(String(payload.decisionId)) };
        if (event.type === 'SIM_DELIVERED') return { ...event, report: copies.get(String(payload.reportId)) };
        return event;
      });
    });
  }
}
