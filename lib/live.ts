import { io, type Socket } from "socket.io-client";
import type {
  ClientEvents, LivePresence, LiveState, ServerEvents, StateEvent, FeedState, MonitorUpdate, DeliveredReport, ReportNotice,
  DecisionEvent, DecisionNotice, TimerEvent, TimerState,
} from "@/shared/realtime";
import { restore } from "./session";

export type LinkState = "Connecting" | "Online" | "Reconnecting" | "Offline" | "Connection error";
export type LiveView = {
  status: LinkState;
  presence: Record<string, LivePresence>;
};
export const initial: LiveView = { status: "Connecting", presence: {} };
type Signal = { kind: "state"; state: LiveState } | { kind: "reload"; teamId?: string };
type FeedSignal =
  | { kind: "timer"; data: TimerState }
  | { kind: "decision"; name: DecisionEvent; data: DecisionNotice }
  | { kind: "joined" }
  | { kind: "change"; data: FeedState | MonitorUpdate }
  | { kind: "available"; data: ReportNotice }
  | { kind: "delivered"; data: DeliveredReport };
const states: StateEvent[] = [
  "exercise:state", "exercise:started", "exercise:paused", "exercise:resumed", "exercise:completed",
  "exercise:cancelled", "participant:joined", "participant:left", "participant:status",
];

export class LiveClient {
  private socket?: Socket<ServerEvents, ClientEvents>;
  private listeners = new Set<(event: Signal) => void>();
  private feeds = new Map<string, Set<(event: FeedSignal) => void>>();
  private watched = new Map<string, number>();
  private versions = new Map<string, number>();
  private ready = false;

  subscribe(handler: (event: Signal) => void) {
    this.listeners.add(handler);
    return () => { this.listeners.delete(handler); };
  }

  private signal(event: Signal) {
    this.listeners.forEach(listener => listener(event));
  }

  subscribeFeed(id: string, listener: (event: FeedSignal) => void) {
    const listeners = this.feeds.get(id) ?? new Set();
    listeners.add(listener);
    this.feeds.set(id, listeners);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) this.feeds.delete(id);
    };
  }

  private feed(id: string, event: FeedSignal) {
    if (this.watched.has(id)) this.feeds.get(id)?.forEach(handler => handler(event));
  }

  private accept = (state: LiveState) => {
    if (!this.watched.has(state.exerciseId)) return;
    if (state.version <= (this.versions.get(state.exerciseId) ?? 0)) return;
    this.versions.set(state.exerciseId, state.version);
    this.signal({ kind: "state", state });
  };

  private join(exerciseId: string) {
    const socket = this.socket;
    if (!socket || !this.ready) return;
    socket.timeout(8000).emit("exercise:join", { exerciseId }, (error, reply) => {
      if (socket !== this.socket || !this.watched.has(exerciseId)) return;
      if (error) {
        if (socket.connected) socket.io.engine.close();
      } else if (reply.ok && reply.state) {
        this.accept(reply.state);
        this.feed(exerciseId, { kind: "joined" });
      }
      else this.signal({ kind: "reload" });
    });
  }

  watch(id: string) {
    const count = this.watched.get(id) ?? 0;
    this.watched.set(id, count + 1);
    if (!count) this.join(id);
    return () => {
      const remaining = (this.watched.get(id) ?? 1) - 1;
      if (remaining) {
        this.watched.set(id, remaining);
        return;
      }
      this.watched.delete(id);
      this.versions.delete(id);
      if (this.ready) this.socket?.emit("exercise:leave", { exerciseId: id }, () => {});
    };
  }

  start(update: (view: LiveView) => void) {
    const url = process.env.NEXT_PUBLIC_SOCKET_URL || location.protocol + "//" + location.hostname + ":5001";
    const socket: Socket<ServerEvents, ClientEvents> = io(url, {
      autoConnect: false, transports: ["websocket"], withCredentials: true,
      reconnection: true, reconnectionDelay: 600, reconnectionDelayMax: 8000,
      timeout: 10000, forceNew: true,
    });
    this.socket = socket;
    let view = initial;
    let stopped = false;
    let recovering = false;
    let retry: number | undefined;
    let delay = 1000;

    const status = (value: LinkState) => {
      if (stopped) return;
      view = { status: value, presence: value === "Online" ? view.presence : {} };
      update(view);
    };
    const reconnect = () => {
      if (stopped || retry !== undefined) return;
      retry = window.setTimeout(() => {
        retry = undefined;
        if (!stopped && !socket.connected) socket.connect();
      }, delay);
      delay = Math.min(15000, delay * 2);
    };
    const renew = async () => {
      if (recovering || stopped) return;
      recovering = true;
      status("Reconnecting");
      try {
        const response = await restore();
        if (stopped) return;
        if (response.status === 401) { location.replace("/login"); return; }
        if (response.ok) socket.connect();
        else reconnect();
      } catch {
        reconnect();
      } finally {
        recovering = false;
      }
    };

    socket.on("connection:ready", () => {
      this.ready = true;
      delay = 1000;
      this.versions.clear();
      status("Online");
      for (const id of this.watched.keys()) this.join(id);
      this.signal({ kind: "reload" });
    });
    socket.on("session:expired", () => {
      this.ready = false;
      socket.disconnect();
      void renew();
    });
    socket.on("disconnect", reason => {
      this.ready = false;
      status(navigator.onLine ? "Reconnecting" : "Offline");
      if (reason === "io server disconnect" && !recovering) reconnect();
    });
    socket.on("connect_error", error => {
      if (error.message === "UNAUTHORIZED") { void renew(); return; }
      status(navigator.onLine ? "Connection error" : "Offline");
      if (!socket.active) reconnect();
    });
    socket.on("connection:error", message => {
      if (message.code === "FORBIDDEN") this.signal({ kind: "reload" });
      else status("Connection error");
    });
    socket.on("team:updated", message => this.signal({ kind: "reload", teamId: message.teamId }));
    socket.on("workspace:refresh", () => this.signal({ kind: "reload" }));
    socket.on("presence:updated", message => {
      const key = message.scope + ":" + message.id;
      if ((view.presence[key]?.revision ?? 0) >= message.revision) return;
      view = { ...view, presence: { ...view.presence, [key]: message } };
      update(view);
    });
    states.forEach(name => socket.on(name, this.accept));
    const timers: TimerEvent[] = ["timer:sync", "timer:paused", "timer:resumed", "timer:expired"];
    const decisions: DecisionEvent[] = ["decision:submitted", "decision:confirmed", "decision:rejected",
      "decision:updated", "monitoring:updated"];
    timers.forEach(name => socket.on(name, data => this.feed(data.exerciseId, { kind: "timer", data })));
    decisions.forEach(name => socket.on(name, data => this.feed(data.exerciseId, { kind: "decision", name, data })));
    const change = (data: FeedState | MonitorUpdate) => this.feed(data.exerciseId, { kind: "change", data });
    socket.on("simulation:updated", change);
    socket.on("simulation:started", change);
    socket.on("simulation:ended", change);
    socket.on("feed:status", change);
    socket.on("feed:restored", change);
    socket.on("report:available", data => this.feed(data.exerciseId, { kind: "available", data }));
    socket.on("report:delivered", data => this.feed(data.exerciseId, { kind: "delivered", data: data.report }));
    const offline = () => { socket.disconnect(); this.ready = false; status("Offline"); };
    const online = () => { if (!socket.connected) socket.connect(); };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    socket.connect();
    return () => {
      stopped = true;
      this.ready = false;
      window.clearTimeout(retry);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      socket.removeAllListeners();
      socket.disconnect();
      this.socket = undefined;
      this.versions.clear();
    };
  }
}
