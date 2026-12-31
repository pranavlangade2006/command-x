import type { Exercise } from '@prisma/client';
import type { TimerState } from '../../../shared/realtime';

export type ClockRow = Pick<Exercise, 'id' | 'status' | 'version' | 'durationSeconds' | 'remainingMs' |
  'deadlineAt' | 'startedAt' | 'endedAt' | 'scenarioSnapshot'>;

export function duration(row: Pick<ClockRow, 'durationSeconds' | 'scenarioSnapshot'>) {
  return row.durationSeconds ?? ((row.scenarioSnapshot as { durationMinutes?: number } | null)?.durationMinutes ?? 15) * 60;
}

export function timer(row: ClockRow, now = Date.now()): TimerState {
  const durationSeconds = duration(row);
  const total = durationSeconds * 1000;
  const legacyElapsed = row.endedAt && row.startedAt ? row.endedAt.getTime() - row.startedAt.getTime() : 0;
  const left = row.status === 'RUNNING' && row.deadlineAt
    ? row.deadlineAt.getTime() - now : row.remainingMs ?? total - legacyElapsed;
  const remainingMs = Math.max(0, Math.min(total, left));
  return {
    exerciseId: row.id, status: row.status, version: row.version, serverNow: now,
    durationSeconds, remainingMs, elapsedMs: total - remainingMs,
    deadlineAt: row.deadlineAt?.toISOString() ?? null,
  };
}

export function expired(row: { deadlineAt: Date | null }) {
  return !!row.deadlineAt && row.deadlineAt.getTime() <= Date.now();
}
