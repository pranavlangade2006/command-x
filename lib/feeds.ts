import { api, type History, type Member } from "./management";
import type { DeliveredReport, FeedStatus } from "@/shared/realtime";

export const modes = {
  NORMAL: "Normal delivery", DELAYED: "Communication Delay", MISSING: "Signal Dropout",
  CONTRADICTORY: "Conflicting Report", UNAVAILABLE: "Information Blackout", INCOMPLETE: "Incomplete Information",
};
export type Mode = keyof typeof modes;
export type Rule = {
  type: Mode; enabled: boolean; active: boolean; delayMs: number; missingProbability: number;
  startsAt: string | null; endsAt: string | null; sources: string[];
};
export type Feed = { status: FeedStatus; configuration?: Rule | null };
export type Original = Omit<DeliveredReport, "deliveredAt" | "incomplete"> & {
  recipientId: string; createdAt: string; scheduledAt: string; deliveredAt: string | null;
  deliveryStatus: "PENDING" | "DELIVERED" | "CANCELLED" | "MISSING";
  alternative: string | null; delivery: { message: string } | null;
};
export type Activity = History & { id: string; payload?: { reportId?: string; type?: Mode; status?: string } };
export type Monitor = { feed: Feed; reports: Original[]; events: Activity[] };
export type TrainingFeed = { feed: Feed; reports: DeliveredReport[]; events: History[] };

async function pages<T extends { id: string }>(path: string) {
  const rows = new Map<string, T>();
  for (let page = 1; ; page++) {
    const batch = await api<T[]>(path + "?limit=100&page=" + page);
    batch.forEach(row => rows.set(row.id, row));
    if (batch.length < 100) return Array.from(rows.values());
  }
}

export const simulation = (id: string) => "simulations/" + id;
export const participants = (id: string) => api<Member[]>("exercises/" + id + "/participants");

export async function monitor(id: string): Promise<Monitor> {
  const path = simulation(id);
  const [feed, reports, events] = await Promise.all([
    api<Feed>(path), pages<Original>(path + "/reports"), pages<Activity>(path + "/history"),
  ]);
  return { feed, reports, events };
}

export async function training(id: string): Promise<TrainingFeed> {
  const path = simulation(id);
  const [feed, reports, events] = await Promise.all([
    api<Feed>(path), pages<DeliveredReport>(path + "/reports"), api<History[]>("exercises/" + id + "/history"),
  ]);
  return { feed, reports, events };
}

export function ordered(reports: DeliveredReport[]) {
  return Array.from(new Map(reports.map(report => [report.id, report])).values())
    .sort((a, b) => b.deliveredAt.localeCompare(a.deliveredAt) || b.id.localeCompare(a.id));
}
