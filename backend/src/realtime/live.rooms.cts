import { Injectable, OnModuleDestroy, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { LivePresence, Reply, StateEvent } from '../../../shared/realtime';
import type { Identity } from '../auth/security.cjs';
import { Sessions } from '../auth/sessions.cjs';
import { visibleTeams } from '../common/management.cjs';
import type { Change } from '../database/changes.cjs';
import { PrismaService } from '../database/prisma.service.cjs';
import { visibility } from '../exercises/exercises.service.cjs';
import { timer } from '../exercises/timer.cjs';
import { events, liveState, meta, type Peer } from './live.types.cjs';

type Client = {
  peer: Peer;
  actor: Identity;
  watched: Set<string>;
  allowed: Set<string>;
  teams: Set<string>;
  delivered: Map<string, number>;
  presence: Map<string, string>;
  expiry: NodeJS.Timeout;
};
type Request = { peer: Peer; id: string; action: 'join' | 'leave' | 'state' };

@Injectable()
export class LiveRooms implements OnModuleDestroy {
  private readonly clients = new Map<string, Client>();
  private revision = 0;
  private tail = Promise.resolve();
  private readonly interval: NodeJS.Timeout;
  private readonly subscription;
  private checking = false;

  constructor(private readonly db: PrismaService, private readonly sessions: Sessions, config: ConfigService) {
    this.subscription = db.commits.subscribe(change => {
      if (this.clients.size) this.schedule(() => this.sync(change));
    });
    this.interval = setInterval(() => {
      if (!this.clients.size || this.checking) return;
      this.checking = true;
      void this.schedule(() => this.validate()).finally(() => { this.checking = false; });
    }, config.getOrThrow<number>('WS_SESSION_CHECK_MS'));
    this.interval.unref();
  }

  // Serialize local membership and presence changes, including changes from REST transactions.
  private schedule<T>(work: () => Promise<T>): Promise<T | undefined> {
    const next = this.tail.then(work).catch(() => {
      // Fail closed if membership cannot be established. Never log handshake or packet contents.
      for (const { peer } of this.clients.values()) {
        peer.emit('connection:error', { ...meta(), code: 'UNAVAILABLE' });
        peer.disconnect(true);
      }
      return undefined;
    });
    this.tail = next.then(() => undefined);
    return next;
  }

  async connect(peer: Peer, actor: Identity) {
    const expiry = setTimeout(() => this.expire(peer), Math.max(0, peer.data.ticket.expiresAt - Date.now()));
    this.clients.set(peer.id, {
      peer, actor, expiry, watched: new Set(), allowed: new Set(), teams: new Set(),
      delivered: new Map(), presence: new Map(),
    });
    await peer.join('user:' + actor.user.id);
    await this.schedule(() => this.sync());
    if (peer.connected) peer.emit('connection:ready', meta());
  }

  disconnect(peer: Peer) {
    const client = this.clients.get(peer.id);
    if (!client) return;
    clearTimeout(client.expiry);
    this.clients.delete(peer.id);
    if (this.clients.size) void this.schedule(() => this.sync());
  }

  private expire(peer: Peer) {
    if (peer.connected) {
      peer.emit('session:expired', meta());
      peer.disconnect(true);
    }
  }

  private async validate() {
    await Promise.all([...this.clients.values()].map(async client => {
      try {
        const actor = await this.sessions.resolve(client.peer.data.ticket);
        if (client.actor.user.role !== actor.user.role) this.expire(client.peer);
        else client.actor = actor;
      } catch (error) {
        if (!(error instanceof UnauthorizedException)) throw error;
        this.expire(client.peer);
      }
    }));
  }

  async command(request: Request): Promise<Reply> {
    const reply = await this.schedule(() => this.sync(undefined, request));
    return reply ?? { ok: false, code: 'UNAVAILABLE' };
  }

  private async scope(actor: Identity, extra: string[]) {
    const [groups, rows] = await Promise.all([
      this.db.team.findMany({
        where: { AND: [visibleTeams(actor), { status: { not: 'ARCHIVED' } }] }, select: { id: true },
      }),
      this.db.exercise.findMany({
        where: { AND: [visibility(actor), { OR: [
          { status: { notIn: ['CANCELLED', 'COMPLETED'] } }, { id: { in: extra } },
        ] }] },
        select: {
          id: true, instructorId: true, status: true, version: true, scheduledAt: true, startedAt: true, endedAt: true,
          durationSeconds: true, remainingMs: true, deadlineAt: true, scenarioSnapshot: true,
          cancelledAt: true, _count: { select: { participants: { where: { status: { not: 'WITHDRAWN' } } } } },
        },
      }),
    ]);
    return { groups: new Set(groups.map(t => t.id)), rows: new Map(rows.map(row => [row.id, row])) };
  }

  private async sync(change?: Change, request?: Request): Promise<Reply | undefined> {
    await this.validate();
    if (change?.kind === 'session') return;
    const clients = [...this.clients.values()];
    const event = change?.kind === 'exercise' ? change.event : undefined;
    const extra = new Set(clients.flatMap(c => [...c.watched]));
    if (event) extra.add(event.exerciseId);
    if (request) extra.add(request.id);

    // One scope query per identity, independent of its number of open tabs.
    const actors = new Map(clients.map(c => [c.actor.user.id, c.actor]));
    const scopes = new Map(await Promise.all([...actors].map(async ([userId, actor]) =>
      [userId, await this.scope(actor, [...extra])] as const)));
    const stamp = meta();
    let reply: Reply | undefined;
    for (const c of clients) {
      const { peer, actor } = c;
      if (!peer.connected) continue;
      const { groups, rows } = scopes.get(actor.user.id)!;
      const instructor = actor.user.role !== 'TRAINEE';
      if (change?.kind === 'decision') {
        const { notice, userId, rejected } = change;
        const row = rows.get(notice.exerciseId);
        if (!row || !c.watched.has(row.id)) continue;
        if (actor.user.role === 'INSTRUCTOR' && row.instructorId !== actor.user.id) continue;
        if (rejected) {
          if (actor.user.id === userId) peer.emit('decision:rejected', notice);
        } else if (instructor || actor.user.id === userId) {
          peer.emit(instructor ? 'decision:submitted' : 'decision:confirmed', notice);
          peer.emit('decision:updated', notice);
          if (instructor) peer.emit('monitoring:updated', notice);
        }
        continue;
      }
      if (change?.kind === 'feed' || change?.kind === 'report' || change?.kind === 'monitor') {
        const notice = change.kind === 'report' ? change.notice : change.kind === 'monitor' ? change : change.state;
        const id = notice.exerciseId;
        const row = rows.get(id);
        if (!row || !c.watched.has(id)) continue;
        if (actor.user.role === 'INSTRUCTOR' && row.instructorId !== actor.user.id) continue;
        if (change.kind === 'feed') {
          peer.emit(change.name, change.state);
        } else if (instructor) {
          peer.emit('simulation:updated', {
            exerciseId: id, eventId: notice.eventId, timestamp: notice.timestamp, refresh: 'reports',
          });
        } else if (change.kind === 'report' && actor.user.id === change.recipientId) {
          peer.emit('report:available', change.notice);
          peer.emit('report:delivered', { ...change.notice, report: change.report });
        }
        continue;
      }
      let refresh = false;
      for (const id of c.teams) {
        if (groups.has(id)) continue;
        await peer.leave('team:' + id);
        await peer.leave('instructor:' + id);
        c.presence.delete('team:' + id);
        refresh = true;
      }
      for (const id of groups) {
        if (!c.teams.has(id)) {
          await peer.join('team:' + id);
          if (instructor) await peer.join('instructor:' + id);
        }
        if (change?.kind === 'team' && id === change.teamId) {
          peer.emit('team:updated', { ...stamp, teamId: id });
        }
      }
      c.teams = groups;
      for (const id of c.watched) {
        if (!rows.has(id)) {
          await this.leave(c, id);
          refresh = true;
        }
      }
      if (request?.peer === peer) {
        const { id, action } = request;
        const row = rows.get(id);
        if (!row || (action === 'state' && !c.watched.has(id))) {
          reply = { ok: false, code: 'FORBIDDEN' };
        } else if (action === 'leave') {
          await this.leave(c, id);
          reply = { ok: true };
        } else {
          if (!c.watched.has(id)) {
            c.watched.add(id);
            await peer.join('exercise:' + id);
          }
          const state = liveState(row);
          c.delivered.set(id, state.version);
          peer.emit('exercise:state', state);
          peer.emit('timer:sync', timer(row));
          reply = { ok: true, state };
        }
      }
      if (event) {
        const id = event.exerciseId;
        const row = rows.get(id);
        if (row && c.watched.has(id)) {
          const last = c.delivered.get(id) ?? 0;
          if (row.version > last) {
            const exact = row.version === event.sequence;
            const message = liveState(row, exact
              ? { eventId: event.id, timestamp: event.occurredAt.toISOString() } : meta());
            const name: StateEvent = exact ? events[event.type] ?? 'exercise:state' : 'exercise:state';
            peer.emit(name, message);
            peer.emit(name === 'exercise:paused' ? 'timer:paused' : name === 'exercise:resumed' ? 'timer:resumed'
              : name === 'exercise:completed' && row.remainingMs === 0 ? 'timer:expired' : 'timer:sync', timer(row));
            c.delivered.set(id, row.version);
          }
        } else if (row || c.allowed.has(id)) {
          refresh = true;
        }
      }
      if (change?.kind === 'team' && (rows.size !== c.allowed.size ||
        [...rows.keys()].some(id => !c.allowed.has(id)))) refresh = true;
      c.allowed = new Set(rows.keys());
      if (refresh) peer.emit('workspace:refresh', stamp);
    }
    this.broadcastPresence();
    return reply;
  }

  private async leave(c: Client, id: string) {
    c.watched.delete(id);
    c.delivered.delete(id);
    c.presence.delete('exercise:' + id);
    await c.peer.leave('exercise:' + id);
  }

  private broadcastPresence() {
    const rooms = new Map<string, { students: Set<string>; staff: Set<string>; clients: Client[] }>();
    for (const client of this.clients.values()) {
      if (!client.peer.connected) continue;
      for (const key of client.peer.rooms) {
        if (!key.startsWith('team:') && !key.startsWith('exercise:')) continue;
        const group = rooms.get(key) ?? { students: new Set<string>(), staff: new Set<string>(), clients: [] };
        const { user } = client.actor;
        (user.role === 'TRAINEE' ? group.students : group.staff).add(user.id);
        group.clients.push(client);
        rooms.set(key, group);
      }
    }
    for (const [key, { students, staff, clients }] of rooms) {
      const scope = key.startsWith('team:') ? 'team' : 'exercise';
      const onlineIds = [...students].sort();
      const signature = onlineIds.join(',') + '/' + staff.size;
      const presence: LivePresence = {
        ...meta(), id: key.split(':')[1]!, scope, revision: ++this.revision,
        online: students.size, instructors: staff.size,
      };
      for (const c of clients) {
        if (c.presence.get(key) === signature) continue;
        c.presence.set(key, signature);
        const directory = scope === 'team' || c.actor.user.role !== 'TRAINEE';
        c.peer.emit('presence:updated', directory ? { ...presence, onlineIds } : presence);
      }
    }
  }

  onModuleDestroy() {
    clearInterval(this.interval);
    this.subscription.unsubscribe();
    for (const c of this.clients.values()) clearTimeout(c.expiry);
    this.clients.clear();
  }
}
