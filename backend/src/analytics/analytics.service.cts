import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { Activity, Entry, Review } from '../../../shared/reviews';
import type { Identity } from '../auth/security.cjs';
import { paging, required, type PageQuery, type Tx } from '../common/management.cjs';
import { PrismaService } from '../database/prisma.service.cjs';
import { visibility } from '../exercises/exercises.service.cjs';
import { activeMs, metrics } from './metrics.cjs';
import { ReflectionService } from './reflection.service.cjs';

export type Selection = { participantId?: string; teamId?: string };
export function access(actor: Identity, id: string) {
  return { id, ...visibility(actor), instructorId: actor.user.role === 'INSTRUCTOR' ? actor.user.id : undefined };
}

export function audienceOf(actor: Identity, filter: Selection) {
  const trainee = actor.user.role === 'TRAINEE';
  const user = filter.participantId?.toLowerCase();
  if (trainee && (filter.teamId || (user && user !== actor.user.id))) throw new ForbiddenException();
  if (user && filter.teamId) throw new BadRequestException();
  if (trainee || user) return 'PERSONAL:' + (user ?? actor.user.id);
  return filter.teamId ? 'GROUP:' + filter.teamId.toLowerCase() : 'EXERCISE';
}

const lifecycle = new Set(['STARTED', 'RUNNING', 'PAUSED', 'RESUMED', 'COMPLETED']);
const publicFeed = new Set(['SIM_FEED_STATUS', 'SIM_FEED_RESTORED', 'SIM_SIMULATION_STARTED', 'SIM_SIMULATION_ENDED']);
const team = { select: { id: true, name: true } };

@Injectable()
export class AnalyticsService {
  constructor(private readonly db: PrismaService, private readonly reflection: ReflectionService) {}

  history(actor: Identity, page: PageQuery) {
    const where = { userId: actor.user.id, exercise: { ...visibility(actor), status: 'COMPLETED' as const } };
    return this.db.$transaction(async tx => {
      const rows = await tx.exerciseParticipant.findMany({
        where, ...paging(page), orderBy: [{ exercise: { endedAt: 'desc' } }, { exerciseId: 'asc' }],
        select: { exerciseId: true, joinedAt: true, status: true, exercise: { select: { scenarioSnapshot: true, endedAt: true } },
          _count: { select: { decisions: true } } },
      });
      const items = rows.map(r => ({
        exerciseId: r.exerciseId, title: (r.exercise.scenarioSnapshot as Prisma.JsonObject | null)?.title ?? null,
        endedAt: r.exercise.endedAt, joinedAt: r.joinedAt, status: r.status, decisions: r._count.decisions,
      }));
      return { items, total: await tx.exerciseParticipant.count({ where }), page: page.page, limit: page.limit };
    });
  }

  read(actor: Identity, id: string, filter: Selection) {
    return this.db.$transaction(tx => this.snapshot(tx, actor, id, filter), { timeout: 10000 });
  }

  async snapshot(tx: Tx, actor: Identity, id: string, filter: Selection): Promise<Review> {
    const audience = audienceOf(actor, filter);
    const personal = audience.startsWith('PERSONAL:');
    const userId = personal ? audience.slice(9) : undefined;
    const row = required(await tx.exercise.findFirst({
      where: access(actor, id),
      include: { team, additionalTeams: { select: { team }, orderBy: { teamId: 'asc' } } },
    }));
    if (row.status !== 'COMPLETED') throw new ConflictException();
    const teams = [row.team, ...row.additionalTeams.map(t => t.team)];
    const group = filter.teamId ? required(teams.find(t => t.id === filter.teamId!.toLowerCase())) : null;
    const roster = await tx.exerciseParticipant.findMany({
      where: { exerciseId: id, userId, OR: [{ status: { not: 'WITHDRAWN' } }, { decisions: { some: {} } }] },
      orderBy: { userId: 'asc' }, select: { userId: true, user: { select: { displayName: true,
        memberships: { where: { teamId: { in: teams.map(t => t.id) } },
          select: { teamId: true, createdAt: true, leftAt: true } } } },
        decisions: { select: { teamId: true }, take: 1, orderBy: [{ decidedAt: 'asc' }, { id: 'asc' }] } },
    });
    // A recorded team takes precedence over the membership interval for non-submitters.
    const people = roster.filter(p => {
      if (!group) return true;
      const at = row.endedAt;
      const teamId = p.decisions[0]?.teamId ?? teams.find(t => p.user.memberships.some(m =>
        m.teamId === t.id && at && m.createdAt <= at && (!m.leftAt || m.leftAt >= at)))?.id;
      return teamId === group.id;
    });
    if (personal) required(people[0]);
    const names = new Map(people.map(p => [p.userId, p.user.displayName]));
    const ids = [...names.keys()];
    const rows = await tx.decision.findMany({
      where: { exerciseId: id, userId: { in: ids }, teamId: group?.id },
      orderBy: [{ decidedAt: 'asc' }, { ordinal: 'asc' }, { id: 'asc' }],
    });
    const decisions: Entry[] = rows.map(d => ({
      id: d.id, userId: d.userId, name: names.get(d.userId)!, at: d.decidedAt.toISOString(),
      action: d.action, rationale: d.rationale, confidence: d.confidence, elapsedMs: d.elapsedMs,
      reportIds: Array.isArray(d.reports) ? d.reports.flatMap(r =>
        r && typeof r === 'object' && !Array.isArray(r) && typeof r.id === 'string' ? [r.id] : []) : null,
    }));
    const participants = people.map(p => ({
      id: p.userId, name: p.user.displayName, decisions: 0, firstResponseMs: null as number | null,
    }));
    const byUser = new Map(participants.map(p => [p.id, p]));
    for (const decision of decisions) {
      const participant = byUser.get(decision.userId)!;
      if (!participant.decisions) participant.firstResponseMs = decision.elapsedMs;
      participant.decisions++;
    }
    const reports = await tx.informationReport.findMany({
      where: { exerciseId: id, recipientId: audience === 'EXERCISE' ? undefined : { in: ids },
        ...(personal && { deliveryStatus: 'DELIVERED', delivery: { isNot: null } }) },
      select: { id: true, deliveredAt: true, deliveryStatus: true, title: true, recipientId: true,
        delivery: { select: { message: true } } }, orderBy: { id: 'asc' },
    });
    const reportIds = new Set(reports.map(r => r.id));
    const events: Activity[] = [];
    const history = await tx.exerciseEvent.findMany({
      where: { exerciseId: id }, orderBy: [{ occurredAt: 'asc' }, { sequence: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, occurredAt: true, type: true, payload: true },
    });
    const simulationTypes: string[] = [];
    for (const event of history) {
      const { type } = event;
      const payload = (event.payload ?? {}) as Prisma.JsonObject;
      const simulation = type.startsWith('SIM_');
      if (!simulation && !lifecycle.has(type)) continue;
      if (simulation) {
        if (personal && !publicFeed.has(type) && type !== 'SIM_DELIVERED') continue;
        if (group || personal) {
          if (payload.recipientId && !names.has(String(payload.recipientId))) continue;
          if (type === 'SIM_CANCELLED' && !payload.recipientId) continue;
          if ((type === 'SIM_REPORT' || type === 'SIM_DELIVERED') &&
            !reportIds.has(String(payload.reportId))) continue;
        }
        simulationTypes.push(type);
        if (type === 'SIM_DELIVERED') continue;
      }
      const detail = [payload.type, payload.status, payload.deliveryStatus].filter(v => typeof v === 'string').join(' · ');
      events.push({ id: event.id, at: event.occurredAt.toISOString(), type, detail });
    }
    for (const r of reports) {
      if (r.deliveryStatus !== 'DELIVERED' || !r.delivery || !r.deliveredAt) continue;
      const name = r.recipientId ? names.get(r.recipientId) : undefined;
      events.push({ id: r.id, at: r.deliveredAt.toISOString(), type: 'SIM_DELIVERED',
        detail: [name, r.title, r.delivery.message].filter(Boolean).join(' · ') });
    }
    events.sort((a, b) => a.at.localeCompare(b.at));
    const scenario = row.scenarioSnapshot as Prisma.JsonObject | null;
    return {
      exerciseId: row.id, title: String(scenario?.title ?? 'Untitled exercise'), description: String(scenario?.description ?? ''),
      status: row.status, startedAt: row.startedAt?.toISOString() ?? null, endedAt: row.endedAt?.toISOString() ?? null,
      audience, label: personal ? people[0]!.user.displayName : group?.name ?? 'Whole exercise',
      teams: audience === 'EXERCISE' ? teams : [], participants, decisions, events, reflection: this.reflection.analyze(decisions),
      stats: metrics(people.length, decisions, activeMs(row, history),
        reports.map(r => r.deliveryStatus ?? 'UNRECORDED'), simulationTypes),
    };
  }
}
