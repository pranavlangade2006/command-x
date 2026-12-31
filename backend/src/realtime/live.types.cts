import { randomUUID } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import type { ClientEvents, ServerEvents, Meta, LiveState, StateEvent } from '../../../shared/realtime';
import type { Identity } from '../auth/security.cjs';
import type { SessionTicket } from '../auth/sessions.cjs';

export type Peer = Socket<ClientEvents, ServerEvents, Record<never, never>, { ticket: SessionTicket; actor: Identity }>;
export type LiveServer = Server<ClientEvents, ServerEvents, Record<never, never>, { ticket: SessionTicket; actor: Identity }>;
export const meta = (): Meta => ({ eventId: randomUUID(), timestamp: new Date().toISOString() });
export const events: Record<string, StateEvent> = {
  RUNNING: 'exercise:started', RESUMED: 'exercise:resumed', PAUSED: 'exercise:paused', COMPLETED: 'exercise:completed',
  CANCELLED: 'exercise:cancelled', JOINED: 'participant:joined', LEFT: 'participant:left',
  CONFIGURED: 'participant:status', DRAFT_WITHDRAWAL: 'participant:left',
};

export function liveState(row: {
  id: string; version: number; status: LiveState['status']; scheduledAt: Date | null;
  durationSeconds: number | null;
  startedAt: Date | null; endedAt: Date | null; cancelledAt: Date | null; _count: { participants: number };
}, stamp = meta()): LiveState {
  return {
    ...stamp, exerciseId: row.id, version: row.version, status: row.status,
    ...(row.durationSeconds !== null && { durationSeconds: row.durationSeconds }),
    participantCount: row._count.participants, scheduledAt: row.scheduledAt?.toISOString() ?? null,
    startedAt: row.startedAt?.toISOString() ?? null, endedAt: row.endedAt?.toISOString() ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
  };
}
