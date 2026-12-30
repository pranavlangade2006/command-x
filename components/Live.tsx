"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { LiveClient, initial, type LiveView } from "@/lib/live";

const Live = createContext<{ client: LiveClient; view: LiveView } | null>(null);

export function LiveProvider({ children }: { children: ReactNode }) {
  const [client] = useState(() => new LiveClient());
  const [view, setView] = useState(initial);
  useEffect(() => client.start(setView), [client]);
  return <Live.Provider value={{ client, view }}>{children}</Live.Provider>;
}

export function useLive() {
  const value = useContext(Live);
  if (!value) throw new Error("Missing live session");
  return value;
}

export function useExerciseRoom(id?: string) {
  const { client, view } = useLive();
  useEffect(() => id ? client.watch(id) : undefined, [client, id]);
  return id ? view.presence["exercise:" + id] : undefined;
}
