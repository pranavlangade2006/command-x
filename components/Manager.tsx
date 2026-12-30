"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { all, type Exercise, type List, type Scenario, type Team } from "@/lib/management";
import { useLive } from "./Live";
import styles from "./management.module.css";

export function useWorkspace(library = false, exercisesOnly = false) {
  const { client, view } = useLive();
  const request = useRef(0);
  const [teams, setTeams] = useState<List<Team>>({ items: [], total: 0 });
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    const generation = ++request.current;
    const [groups, sessions, catalog] = await Promise.all([
      exercisesOnly ? null : all<Team>("teams"), all<Exercise>("exercises"), library ? all<Scenario>("scenarios") : null,
    ]);
    if (request.current !== generation) return;
    if (groups) setTeams(groups);
    setExercises(previous => {
      const latest = new Map(previous.map(item => [item.id, item]));
      return sessions.items.map(item => {
        const current = latest.get(item.id);
        return current && current.version > item.version ? current : item;
      });
    });
    if (catalog) setScenarios(catalog.items);
  }, [library, exercisesOnly]);
  const run = useCallback(async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to complete the request.");
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => { run(reload).finally(() => setLoading(false)); }, [run, reload]);
  useEffect(() => {
    let timer: number | undefined;
    const unsubscribe = client.subscribe(signal => {
      if (signal.kind === "reload") {
        if (exercisesOnly && signal.teamId) return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          reload().catch(() => setError("Could not synchronize. Refresh to try again."));
        }, 100);
        return;
      }
      const { state } = signal;
      setExercises(previous => previous.map(item =>
        item.id === state.exerciseId && item.version < state.version
          ? { ...item, ...state } : item));
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
      request.current++;
    };
  }, [client, reload, exercisesOnly]);
  return { teams, scenarios, exercises, loading, busy, error, run, reload, setError, view };
}

export type Workspace = ReturnType<typeof useWorkspace>;

export function Manager({ title, close, workspace, children }: {
  title: string; close: () => void; workspace: Workspace; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog className={styles.dialog} ref={ref} aria-label={title}
      onCancel={event => { event.preventDefault(); if (!workspace.busy) close(); }}>
      <header className="panel-header">
        <h2>{title}</h2>
        <button type="button" className="primary-button" disabled={workspace.busy} onClick={close}>Close</button>
      </header>
      <fieldset disabled={workspace.busy}>{children}</fieldset>
      {workspace.busy && <p role="status">Updating...</p>}
      {workspace.error && <p role="alert">{workspace.error}</p>}
    </dialog>
  );
}

export function Feedback({ workspace }: { workspace: Workspace }) {
  if (workspace.loading) return <p className="empty">Loading...</p>;
  if (workspace.error) return <p role="alert">{workspace.error}{" "}
    <button className="primary-button" onClick={() => workspace.run(workspace.reload)}>Refresh</button>
  </p>;
  return null;
}
