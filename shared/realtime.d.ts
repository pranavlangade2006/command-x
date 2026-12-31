export type ExerciseStatus = "DRAFT" | "SCHEDULED" | "RUNNING" | "PAUSED" | "COMPLETED" | "CANCELLED";
export type Meta = { eventId: string; timestamp: string };
export type TimerState = {
  exerciseId: string; version: number; status: ExerciseStatus; serverNow: number;
  durationSeconds: number; remainingMs: number; elapsedMs: number; deadlineAt: string | null;
};
export type TimerEvent = "timer:sync" | "timer:paused" | "timer:resumed" | "timer:expired";
export type DecisionEvent = "decision:submitted" | "decision:confirmed" | "decision:updated"
  | "monitoring:updated" | "decision:rejected";
export type DecisionNotice = Meta & { exerciseId: string; decisionId?: string };
export type LiveState = Meta & {
  durationSeconds?: number;
  exerciseId: string; version: number; status: ExerciseStatus; participantCount: number;
  scheduledAt: string | null; startedAt: string | null; endedAt: string | null;
  cancelledAt: string | null;
};
export type LivePresence = Meta & {
  scope: "team" | "exercise"; id: string; revision: number;
  online: number; instructors: number; onlineIds?: string[];
};
export type LiveError = "UNAUTHORIZED" | "FORBIDDEN" | "INVALID" | "LIMIT" | "UNAVAILABLE";
export type Reply = { ok: true; state?: LiveState } | { ok: false; code: LiveError };
export type Command = { exerciseId: string };
export type StateEvent =
  | "exercise:state" | "exercise:started" | "exercise:paused" | "exercise:resumed"
  | "exercise:completed" | "exercise:cancelled" | "participant:joined"
  | "participant:left" | "participant:status";

export type FeedStatus = "NORMAL" | "SIMULATED" | "UNAVAILABLE" | "PAUSED" | "STOPPED" | "WAITING";
export type FeedEvent = "simulation:updated" | "simulation:started" | "simulation:ended"
  | "feed:status" | "feed:restored";
export type FeedState = Meta & { exerciseId: string; status: FeedStatus };
export type MonitorUpdate = Meta & { exerciseId: string; refresh: "reports" };
export type ReportNotice = Meta & { exerciseId: string; reportId: string };
export type DeliveredReport = {
  id: string; exerciseId: string; source: string; title: string; content: string;
  reliability: "LOW" | "MEDIUM" | "HIGH"; deliveredAt: string; incomplete: boolean;
};
export type ServerEvents = Record<StateEvent, (state: LiveState) => void>
  & Record<TimerEvent, (state: TimerState) => void>
  & Record<DecisionEvent, (notice: DecisionNotice) => void>
  & Record<Exclude<FeedEvent, "simulation:updated">, (state: FeedState) => void> & {
  "simulation:updated": (message: FeedState | MonitorUpdate) => void;
  "report:available": (notice: ReportNotice) => void;
  "report:delivered": (report: ReportNotice & { report: DeliveredReport }) => void;
  "connection:ready": (message: Meta) => void;
  "session:expired": (message: Meta) => void;
  "connection:error": (message: Meta & { code: LiveError }) => void;
  "presence:updated": (presence: LivePresence) => void;
  "team:updated": (message: Meta & { teamId: string }) => void;
  "workspace:refresh": (message: Meta) => void;
};
export type ClientEvents = Record<"exercise:join" | "exercise:leave" | "exercise:state",
  (payload: Command, reply: (result: Reply) => void) => void>;
