import type { ExerciseEvent } from '@prisma/client';
import type { DecisionNotice, DeliveredReport, FeedEvent, FeedState, ReportNotice } from '../../../shared/realtime';

export type Change =
  | { kind: 'decision'; userId: string; notice: DecisionNotice; rejected?: boolean }
  | { kind: 'monitor'; exerciseId: string; eventId: string; timestamp: string }
  | { kind: 'feed'; name: FeedEvent; state: FeedState }
  | { kind: 'report'; notice: ReportNotice; recipientId: string; report: DeliveredReport }
  | { kind: 'exercise'; event: Pick<ExerciseEvent, 'exerciseId' | 'id' | 'sequence' | 'type' | 'occurredAt'> }
  | { kind: 'team'; teamId: string }
  | { kind: 'session'; userId: string };

export type Publish = (change: Change) => void;
