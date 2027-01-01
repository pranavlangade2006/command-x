import { restore } from "./session";

export type Member = { id: string; displayName: string; role: string; status: string };
export type Team = {
  id: string; name: string; status: string; ownerId: string | null;
  instructorId: string | null; instructor: Member | null; _count: { members: number };
};
export type Directory = Team & { members: Member[] };
export type Scenario = {
  id: string; title: string; description: string; domain: string; environment: string;
  learningObjectives: string[]; informationSources: string[]; durationMinutes: number;
  capacity: number; difficulty: string; authorId: string; status: string;
};
export type Exercise = {
  durationSeconds: number;
  id: string; scenario: Scenario; teamId: string; teamIds: string[]; joinCode?: string;
  status: string; scheduledAt: string | null; participantCount: number; version: number; instructorId?: string;
};
export type History = { type: string; occurredAt: string };
export type List<T> = { items: T[]; total: number; memberCount?: number; online?: number };

export async function api<T>(path: string, method = "GET", data?: unknown): Promise<T> {
  return (await apiResponse(path, method, data)).json();
}

export async function apiResponse(path: string, method = "GET", data?: unknown): Promise<Response> {
  const send = () => fetch("/api/v1/" + path, {
    method, credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(path.endsWith("/pdf") ? 50000 : 15000),
    headers: { "Content-Type": "application/json", "X-Command-X": "1" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  let result = await send();
  if (result.status === 401) {
    const renewed = await restore();
    if (renewed.ok) result = await send();
    else if (renewed.status === 401) location.replace("/login");
  }
  if (!result.ok) {
    const messages: Record<number, string> = {
      400: "Check the fields, participant choices and schedule.",
      403: "You don't have permission for this action. Check team membership.",
      404: "The record or code is unavailable. Check your details.",
      409: "This conflicts with an existing record, the current exercise state, capacity or a used or expired code. Refresh and try again.",
      429: "Too many attempts. Please wait a minute.",
    };
    throw new Error(messages[result.status] ?? "Could not reach the training service. Try again.");
  }
  return result;
}

export async function all<T>(path: string): Promise<List<T>> {
  const prefix = path + (path.includes("?") ? "&" : "?") + "limit=100&page=";
  const result = await api<List<T>>(prefix + 1);
  const last = Math.ceil(result.total / 100);
  for (let page = 2; page <= last; page++) {
    const more = await api<List<T>>(prefix + page);
    result.items.push(...more.items);
  }
  return result;
}

export function time(value: string | null) {
  return value ? new Date(value).toLocaleString() : "Unscheduled";
}

export function localTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
