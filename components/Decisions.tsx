"use client";

import { useEffect, useRef, useState } from "react";
import type { TimerState } from "@/shared/realtime";
import { all, api, time, type Exercise } from "@/lib/management";
import { useSnapshot } from "./Feed";
import { useLive } from "./Live";
import styles from "./feed.module.css";

type Decision = {
  id: string; userId: string; teamId: string | null; action: string; rationale: string | null;
  confidence: number | null; decidedAt: string; elapsedMs: number | null;
};
type Person = { id: string; displayName: string; teamId?: string; submitted: number };
type Summary = { teams: { id: string; name: string }[]; participants: Person[]; decisions: Decision[] };
const path = (id: string) => "decisions/" + id;
const mine = async (id: string) => (await all<Decision>(path(id) + "/mine")).items;
const monitor = (id: string) => api<Summary>(path(id) + "/monitoring");

function format(seconds: number) {
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map(v => String(v).padStart(2, "0")).join(":");
}

// Anchor server samples to a monotonic clock. The browser wall clock may be wrong.
export function useCountdown(exercise?: Exercise) {
  const { client } = useLive();
  const id = exercise?.id, version = exercise?.version;
  const [display, setDisplay] = useState<{ id: string; version: number; seconds: number }>();
  useEffect(() => {
    if (!id || !version) return;
    const minimumVersion = version;
    let active = true;
    let sample: TimerState | undefined;
    let anchor = 0;
    let previous = -1;
    const tick = () => {
      if (!sample) return;
      const delta = sample.status === "RUNNING" ? performance.now() - anchor : 0;
      const seconds = Math.max(0, Math.ceil((sample.remainingMs - delta) / 1000));
      if (previous !== seconds) {
        previous = seconds;
        setDisplay({ id, version: sample.version, seconds });
      }
    };
    function accept(state: TimerState, at: number) {
      if (!active || state.exerciseId !== id || state.version < minimumVersion || (sample &&
        (sample.version > state.version || (sample.version === state.version && sample.serverNow > state.serverNow)))) return;
      if (sample?.version !== state.version) previous = -1;
      sample = state;
      anchor = at;
      tick();
    }
    const sync = async () => {
      const start = performance.now();
      try {
        const result = await api<TimerState>(path(id) + "/timer");
        accept(result, (start + performance.now()) / 2);
      } catch { /* Keep the last sample until the next successful sync. */ }
    };
    const unsubscribe = client.subscribeFeed(id, event => {
      if (event.kind === "timer") accept(event.data, performance.now());
      if (event.kind === "joined") void sync();
    });
    void sync();
    const ticks = window.setInterval(tick, 200);
    const correction = window.setInterval(() => {
      if (!sample || sample.status === "RUNNING") void sync();
    }, 30000);
    const visible = () => { if (!document.hidden) void sync(); };
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener("visibilitychange", visible);
      window.clearInterval(ticks);
      window.clearInterval(correction);
    };
  }, [client, id, version]);
  return display && display.id === id && display.version >= (version ?? 0) ? display.seconds : undefined;
}

export function Countdown({ seconds }: { seconds?: number }) {
  return <div className="timer" role="timer" aria-label="Time remaining" data-remaining={seconds}>
    {seconds === undefined ? "--:--" : format(seconds)}
  </div>;
}

function History({ rows, people }: { rows: Decision[]; people?: Person[] }) {
  return <div className={styles.list}>
    {rows.map(row => <article key={row.id} data-decision={row.id} className={styles.summary}>
      <strong>{people && people.find(p => p.id === row.userId)?.displayName + " · "}{row.action}</strong>
      {row.confidence !== null && <span> · {row.confidence}% confidence</span>}
      <p>{time(row.decidedAt)}{row.elapsedMs !== null && " · " + format(Math.floor(row.elapsedMs / 1000)) + " elapsed"}</p>
      <p>{row.rationale}</p>
    </article>)}
  </div>;
}

export function DecisionMonitor({ exercise }: { exercise: Exercise }) {
  const { data, error, reload } = useSnapshot(exercise.id, exercise.version, monitor, "decisions");
  const [team, setTeam] = useState("");
  const [person, setPerson] = useState("");
  if (error) return <p role="alert">{error} <button onClick={reload}>Retry</button></p>;
  if (!data) return <p className="empty">Loading decisions…</p>;
  const people = data.participants.filter(p => !team || p.teamId === team);
  const rows = data.decisions.filter(d => (!team || d.teamId === team) && (!person || d.userId === person));
  const pending = people.filter(p => !p.submitted && (!person || p.id === person));
  return <section className={styles.summary}>
    <h3>Decision history</h3>
    <label className="field-label" htmlFor="filter-team">Team</label>
    <select id="filter-team" value={team} onChange={e => { setTeam(e.target.value); setPerson(""); }}>
      <option value="">All teams</option>
      {data.teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
    </select>
    <label className="field-label" htmlFor="filter-person">Participant</label>
    <select id="filter-person" value={person} onChange={e => setPerson(e.target.value)}>
      <option value="">All participants</option>
      {people.map(p => <option key={p.id} value={p.id}>{p.displayName}</option>)}
    </select>
    <p role="status">{rows.length} submitted · {pending.length} pending</p>
    {!!pending.length && <p>Awaiting {pending.map(p => p.displayName).join(", ")}</p>}
    <History rows={rows} people={data.participants} />
  </section>;
}

export function DecisionPanel({ exercise, seconds }: { exercise: Exercise; seconds?: number }) {
  const { data, error, reload } = useSnapshot(exercise.id, exercise.version, mine, "decisions");
  const [action, select] = useState("");
  const [rationale, write] = useState("");
  const [confidence, rate] = useState(50);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const retry = useRef<{ key: string; requestId: string } | null>(null);
  const archived = ["CANCELLED", "COMPLETED"].includes(exercise.status);
  const disabled = !data || exercise.status !== "RUNNING" || !seconds || busy;
  const valid = !!action && !!rationale.trim() && !disabled;
  async function submit() {
    if (!valid || !data || !confirm("Submit this decision? Once recorded, it cannot be edited.")) return;
    setBusy(true);
    const body = { action, rationale: rationale.trim(), confidence, expectedCount: data.length };
    const key = JSON.stringify(body);
    if (retry.current?.key !== key) retry.current = { key, requestId: crypto.randomUUID() };
    try {
      const saved = await api<Decision>(path(exercise.id), "POST", { ...body, requestId: retry.current.requestId });
      select(""); write(""); rate(50);
      setNotice("Decision recorded · " + time(saved.decidedAt));
      retry.current = null;
    } catch {
      setNotice("Submission not confirmed. Check your history and exercise status before retrying.");
    } finally {
      reload();
      setBusy(false);
    }
  }
  return <section className="panel decision-panel">
    {archived ? <p className="event-log">Read-only exercise history</p> : <>
      <div className="panel-header"><div>
        <h2>Decision</h2>
        <p>{disabled && !busy ? "Decisions open during a running exercise." : "Select your response and provide reasoning."}</p>
      </div></div>
      <div className="decision-buttons">
        {["Continue Mission", "Request Information", "Hold Position", "Change Plan"].map(item =>
          <button key={item} disabled={disabled} aria-pressed={action === item}
            className={action === item ? "selected" : ""} onClick={() => { select(item); setNotice(""); }}>{item}</button>)}
      </div>
      <textarea placeholder="Enter your decision rationale..." aria-label="Decision rationale" required
        disabled={disabled} value={rationale} maxLength={4000} onChange={e => write(e.target.value)} />
      <div className="confidence-row">
        <label htmlFor="confidence">Confidence: <strong>{confidence}%</strong></label>
        <input id="confidence" type="range" min="0" max="100" value={confidence}
          disabled={disabled} onChange={e => rate(Number(e.target.value))} />
      </div>
      <button className="primary-button" disabled={!valid} onClick={submit}>
        {busy ? "Submitting…" : "Submit Decision"}
      </button>
    </>}
    {notice && <p role="status" className={styles.summary}>{notice}</p>}
    {error ? <p role="alert">{error} <button onClick={reload}>Retry</button></p> :
      !data ? <p className="empty">Loading decisions…</p> :
      !!data.length && <><h3 className={styles.summary}>Your decision history</h3><History rows={data} /></>}
  </section>;
}
