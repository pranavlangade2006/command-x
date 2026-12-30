import type { ExerciseEvent } from '@prisma/client';

export type Change =
  | { kind: 'exercise'; event: Pick<ExerciseEvent, 'exerciseId' | 'id' | 'sequence' | 'type' | 'occurredAt'> }
  | { kind: 'team'; teamId: string }
  | { kind: 'session'; userId: string };

export type Publish = (change: Change) => void;
