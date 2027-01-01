import type { Entry, Review } from '../../../shared/reviews';

type Period = { startedAt: Date | null; endedAt: Date | null; durationSeconds: number | null; remainingMs: number | null };
type Stamp = { type: string; occurredAt: Date };

export function activeMs(row: Period, history: Stamp[]): number | null {
  const { startedAt, endedAt, durationSeconds, remainingMs } = row;
  if (durationSeconds != null && remainingMs != null) {
    const active = durationSeconds * 1000 - remainingMs;
    return remainingMs >= 0 && active >= 0 ? active : null;
  }
  if (!startedAt || !endedAt || endedAt < startedAt) return null;
  let paused: number | null = null;
  let total = endedAt.getTime() - startedAt.getTime();
  let previous = startedAt.getTime();
  for (const { type, occurredAt } of history) {
    if (type !== 'PAUSED' && type !== 'RESUMED') continue;
    const at = occurredAt.getTime();
    if (at < previous || occurredAt > endedAt) return null;
    previous = at;
    if (type === 'PAUSED') {
      if (paused !== null) return null;
      paused = at;
    } else {
      if (paused === null || at < paused) return null;
      total -= at - paused;
      paused = null;
    }
  }
  if (paused !== null) total -= endedAt.getTime() - paused;
  return total >= 0 ? total : null;
}

export function counts(values: string[]) {
  const result: Record<string, number> = {};
  for (const value of values) result[value] = (result[value] ?? 0) + 1;
  return result;
}

export function metrics(participants: number, decisions: Pick<Entry, 'userId' | 'confidence' | 'elapsedMs'>[],
  duration: number | null, deliveryStatuses: string[], events: string[]): Review['stats'] {
  const respondents = new Set(decisions.map(d => d.userId)).size;
  const times = decisions.flatMap(d => d.elapsedMs === null ? [] : [d.elapsedMs]).sort((a, b) => a - b);
  const n = times.length;
  const confidence = ['0–24%', '25–49%', '50–74%', '75–100%', 'Unrecorded'].map(label => ({ label, count: 0 }));
  for (const { confidence: value } of decisions) {
    confidence[value === null ? 4 : Math.min(3, Math.floor(value / 25))]!.count++;
  }
  return {
    participants, respondents, decisions: decisions.length, activeMs: duration,
    participation: participants ? Math.round(respondents * 1000 / participants) / 10 : null,
    samples: n, averageMs: n ? Math.round(times.reduce((total, t) => total + t, 0) / n) : null,
    medianMs: n ? (times[Math.floor((n - 1) / 2)]! + times[Math.floor(n / 2)]!) / 2 : null,
    confidence, deliveries: counts(deliveryStatuses), simulations: events.length, simulationTypes: counts(events),
  };
}
