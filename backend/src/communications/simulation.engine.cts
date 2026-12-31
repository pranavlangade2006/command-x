import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { ExerciseStatus, InformationReport, Prisma, Simulation, SimulationType } from '@prisma/client';
import type { DeliveredReport, FeedEvent, FeedStatus } from '../../../shared/realtime';
import type { Publish, Change } from '../database/changes.cjs';
import { PrismaService } from '../database/prisma.service.cjs';
import type { Tx } from '../common/management.cjs';
import type { ReportDto } from './simulation.dto.cjs';
import { expired } from '../exercises/timer.cjs';

export function inWindow(config: Simulation | null, status: ExerciseStatus, now: Date) {
  return !!config?.enabled && config.type !== 'NORMAL' && status === 'RUNNING'
    && (!config.startsAt || config.startsAt <= now) && (!config.endsAt || config.endsAt > now);
}

export function feed(config: Simulation | null, status: ExerciseStatus, now: Date): FeedStatus {
  if (status === 'PAUSED') return 'PAUSED';
  if (status === 'COMPLETED' || status === 'CANCELLED') return 'STOPPED';
  if (status !== 'RUNNING') return 'WAITING';
  if (!inWindow(config, status, now)) return 'NORMAL';
  return config?.type === 'UNAVAILABLE' ? 'UNAVAILABLE' : 'SIMULATED';
}

export function plan(config: Simulation | null, dto: ReportDto, now: Date, sample: number) {
  const simulationType: SimulationType = config && inWindow(config, 'RUNNING', now)
    && Array.isArray(config.sources) && config.sources.includes(dto.source) ? config.type : 'NORMAL';
  if (simulationType === 'CONTRADICTORY' && (!dto.alternative || dto.alternative === dto.content)) {
    throw new BadRequestException();
  }
  const scheduledAt = simulationType === 'DELAYED' ? new Date(now.getTime() + config!.delayMs)
    : simulationType === 'UNAVAILABLE' ? config!.endsAt! : now;
  const missing = simulationType === 'MISSING' && sample < config!.missingProbability;
  return { simulationType, scheduledAt, deliveryStatus: missing ? 'MISSING' as const : 'PENDING' as const };
}

function render(row: InformationReport) {
  if (row.simulationType === 'CONTRADICTORY') return row.content + '\nConflicting account: ' + row.alternative;
  if (row.simulationType === 'INCOMPLETE') {
    const chars = Array.from(row.content);
    return chars.slice(0, Math.floor(chars.length / 2)).join('') + ' [information missing]';
  }
  return row.content;
}

// Only the committed delivery copy may appear in a trainee response.
export function projection(row: InformationReport, message: string): DeliveredReport {
  return {
    id: row.id, exerciseId: row.exerciseId, title: row.title, source: row.source!,
    content: message, reliability: row.reliability, deliveredAt: row.deliveredAt!.toISOString(),
    incomplete: row.simulationType === 'INCOMPLETE',
  };
}

export function logEvent(tx: Tx, exerciseId: string, type: string, occurredAt: Date, payload: Prisma.InputJsonObject) {
  return tx.exerciseEvent.create({ data: { exerciseId, type: 'SIM_' + type, occurredAt, payload } });
}

@Injectable()
export class SimulationEngine implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private readonly logger = new Logger(SimulationEngine.name);
  constructor(private readonly db: PrismaService) {}

  // Clock and sampling are local to the simulation. Authentication always uses real time.
  now() { return new Date(); }
  sample() { return Math.random(); }

  onModuleInit() {
    this.timer = setInterval(() => {
      if (this.running) return;
      this.running = this.tick().catch(() => this.logger.warn('Simulation sweep unavailable. Will retry.'))
        .finally(() => { this.running = undefined; });
    }, 1000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.running;
  }

  // Caller holds the exercise row lock. Neither the exercise version nor its sequence is consumed.
  async reconcile(tx: Tx, publish: Publish, config: Simulation, status: ExerciseStatus, now: Date,
    reason?: 'updated' | 'restored' | 'lifecycle') {
    const { exerciseId } = config;
    const active = inWindow(config, status, now);
    const state = feed(config, status, now);
    const notify = async (name: FeedEvent) => {
      const event = await logEvent(tx, exerciseId, name.toUpperCase().replace(':', '_'), now, { status: state });
      publish({ kind: 'feed', name, state: { exerciseId, status: state, eventId: event.id, timestamp: now.toISOString() } });
    };
    if (reason === 'updated' || reason === 'restored') await notify('simulation:updated');
    if (active !== config.active) {
      await tx.simulation.update({ where: { exerciseId }, data: { active } });
      await notify(active ? 'simulation:started' : 'simulation:ended');
    }
    if (reason || active !== config.active) await notify('feed:status');
    if (reason === 'restored' || (config.active && state === 'NORMAL')) await notify('feed:restored');
    return { ...config, active };
  }

  async transition(tx: Tx, publish: Publish, exerciseId: string, status: ExerciseStatus) {
    const config = await tx.simulation.findUnique({ where: { exerciseId } });
    const now = this.now();
    if (status === 'COMPLETED' || status === 'CANCELLED') await this.cancel(tx, exerciseId, now, publish);
    if (!config) return;
    if (status === 'PAUSED') {
      await tx.simulation.update({ where: { exerciseId }, data: { pausedAt: now } });
    } else if (status === 'RUNNING' && config.pausedAt) {
      // Delay is measured in active time. Absolute availability windows use wall time.
      const micros = Math.max(0, now.getTime() - config.pausedAt.getTime()) * 1000;
      await tx.$executeRaw`UPDATE InformationReport
        SET scheduledAt = TIMESTAMPADD(MICROSECOND, ${micros}, scheduledAt), updatedAt = ${now}
        WHERE exerciseId = ${exerciseId} AND deliveryStatus = 'PENDING' AND simulationType = 'DELAYED'`;
      await tx.simulation.update({ where: { exerciseId }, data: { pausedAt: null } });
    } else if (status === 'COMPLETED' || status === 'CANCELLED') {
      await tx.simulation.update({ where: { exerciseId }, data: { enabled: false, pausedAt: null } });
    }
    await this.reconcile(tx, publish, config, status, now, 'lifecycle');
  }

  async cancel(tx: Tx, exerciseId: string, now: Date, publish: Publish, recipientId?: string) {
    const { count } = await tx.informationReport.updateMany({
      where: { exerciseId, recipientId, deliveryStatus: 'PENDING' }, data: { deliveryStatus: 'CANCELLED' },
    });
    if (count) {
      const event = await logEvent(tx, exerciseId, 'CANCELLED', now, { count, recipientId: recipientId ?? null });
      publish({ kind: 'monitor', exerciseId, eventId: event.id, timestamp: now.toISOString() });
    }
  }

  async deliver(tx: Tx, publish: Publish, row: InformationReport, now: Date) {
    const { id, exerciseId, recipientId } = row;
    if (!recipientId || row.deliveryStatus !== 'PENDING') return;
    const eligible = await tx.exerciseParticipant.findFirst({ where: {
      exerciseId, userId: recipientId, status: { in: ['ASSIGNED', 'JOINED'] },
      user: { status: 'ACTIVE', role: 'TRAINEE' },
    } });
    if (!eligible) return this.cancel(tx, exerciseId, now, publish, recipientId);
    const claim = await tx.informationReport.updateMany({
      where: { id, exerciseId, deliveryStatus: 'PENDING' },
      data: { deliveryStatus: 'DELIVERED', deliveredAt: now },
    });
    if (!claim.count) return;
    const message = render(row);
    await tx.communicationEvent.create({ data: {
      reportId: id, exerciseId, message, channel: 'FICTIONAL_REPORT', occurredAt: now,
    } });
    const event = await logEvent(tx, exerciseId, 'DELIVERED', now, { reportId: id, recipientId });
    publish({ kind: 'report', recipientId, report: projection({ ...row, deliveredAt: now }, message),
      notice: { exerciseId, reportId: id, eventId: event.id, timestamp: now.toISOString() } });
  }

  async tick(exerciseIds?: string[]) {
    const now = this.now();
    // Test clocks must never advance unrelated exercises in the same development database.
    const exerciseId = exerciseIds && { in: exerciseIds };
    const due = await this.db.informationReport.findMany({
      where: { exerciseId, deliveryStatus: 'PENDING', scheduledAt: { lte: now }, exercise: { status: 'RUNNING' } },
      select: { exerciseId: true }, orderBy: { scheduledAt: 'asc' }, take: 100,
    });
    const windows = await this.db.simulation.findMany({
      where: { exerciseId, enabled: true, type: { not: 'NORMAL' }, exercise: { status: 'RUNNING' }, OR: [
        { active: true, endsAt: { lte: now } },
        { active: false, AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ] },
      ] }, select: { exerciseId: true }, take: 100,
    });
    for (const exerciseId of new Set([...windows, ...due].map(item => item.exerciseId))) {
      try {
        await this.processExercise(exerciseId);
      } catch {
        this.logger.warn('Could not process a simulation batch. Will retry.');
      }
    }
  }

  private async processExercise(exerciseId: string) {
    const changes: Change[] = [];
    const publish: Publish = change => changes.push(change);
    await this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM Exercise WHERE id = ${exerciseId} FOR UPDATE`;
      const row = await tx.exercise.findUnique({ where: { id: exerciseId }, include: { simulation: true } });
      if (row?.status !== 'RUNNING' || expired(row)) return;
      const now = this.now();
      if (row.simulation) await this.reconcile(tx, publish, row.simulation, row.status, now);
      const reports = await tx.informationReport.findMany({
        where: { exerciseId, deliveryStatus: 'PENDING', scheduledAt: { lte: now } },
        orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }], take: 25,
      });
      for (const report of reports) {
        if (expired(row)) break;
        await this.deliver(tx, publish, report, this.now());
      }
    }, { timeout: 10000, isolationLevel: 'ReadCommitted' });
    for (const change of changes) this.db.commits.next(change);
  }
}
