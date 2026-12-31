"use client";

import { useEffect, useRef, useState } from "react";
import { useLive } from "./Live";
import { useProfile } from "./Session";
import { ordered, training } from "@/lib/feeds";
import { time, type Exercise } from "@/lib/management";
import type { DeliveredReport } from "@/shared/realtime";
import styles from "./feed.module.css";

// A room acknowledgement closes the gap between the initial read and subscription.
// Coalesce related lifecycle notifications and ignore stale requests after selection changes.
export function useSnapshot<T>(id: string | undefined, version: number, load: (id: string) => Promise<T>,
  watch: "manager" | "trainee" | "roster" | "decisions") {
  const { client } = useLive();
  const [snapshot, setSnapshot] = useState<{ id: string; data?: T; error?: string }>();
  const retry = useRef<() => void>(() => {});
  useEffect(() => {
    if (!id) return;
    let active = true;
    let generation = 0;
    let reading = false;
    let timer: number;
    const refresh = (delay = 100) => {
      const request = ++generation;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        reading = true;
        load(id).then(data => {
          if (active && request === generation) setSnapshot({ id, data });
        }).catch(() => {
          if (active && request === generation) setSnapshot({ id, error: "Could not synchronize exercise data." });
        }).finally(() => { if (request === generation) reading = false; });
      }, delay);
    };
    retry.current = refresh;
    refresh();
    const unsubscribe = client.subscribeFeed(id, event => {
      if (watch === "decisions" && event.kind === "decision") refresh();
      // A feed transition during an outstanding read must outrank its older snapshot.
      if (event.kind === "joined" || (event.kind === "change" &&
        (watch === "manager" || (watch === "trainee" && reading)))) refresh();
    });
    return () => {
      active = false;
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [id, version, client, load, watch]);
  const current = snapshot?.id === id ? snapshot : undefined;
  return { data: current?.data, error: current?.error, reload: () => retry.current() };
}

function ReportCard({ report, storageKey }: { report: DeliveredReport; storageKey: string }) {
  const key = storageKey + report.id;
  const [read, setRead] = useState(() => {
    try { return localStorage.getItem(key) === "1"; } catch { return false; }
  });
  useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === key) setRead(event.newValue === "1"); };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  return <details className={styles.report} data-report={report.id} onToggle={event => {
    if (!event.currentTarget.open || read) return;
    setRead(true);
    try { localStorage.setItem(key, "1"); } catch { /* Private browsing may disable storage. */ }
  }}>
    <summary className="intel-card">
      <span>
        {!read && <b>Unread · </b>}<strong>{report.title}</strong>
        <small>{report.source} · {time(report.deliveredAt)}</small>
        <small>{report.incomplete ? "Incomplete" : "Complete"}</small>
      </span>
      <span title="Reliability">{report.reliability}</span>
    </summary>
    <p>{report.content}</p>
  </details>;
}

export function TrainingReports({ exercise }: { exercise: Exercise }) {
  const { client, view } = useLive();
  const profile = useProfile();
  const { id, version } = exercise;
  const { data, error, reload } = useSnapshot(id, version, training, "trainee");
  const [live, setLive] = useState<DeliveredReport[]>([]);
  const [status, setStatus] = useState(data?.feed.status);
  const refresh = useRef(reload);
  useEffect(() => { refresh.current = reload; });
  useEffect(() => { setStatus(data?.feed.status); }, [data]);
  useEffect(() => {
    const pending = new Set<string>();
    let timer: number;
    const unsubscribe = client.subscribeFeed(id, event => {
      if (event.kind === "change" && "status" in event.data) setStatus(event.data.status);
      if (event.kind === "available") {
        pending.add(event.data.reportId);
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          if (pending.size) refresh.current();
          pending.clear();
        }, 1000);
      }
      if (event.kind === "delivered" && event.data.exerciseId === id) {
        pending.delete(event.data.id);
        setLive(rows => ordered([...rows, event.data]));
      }
    });
    return () => { window.clearTimeout(timer); unsubscribe(); };
  }, [id, client]);

  const reports = ordered([...(data?.reports ?? []), ...live]);
  const latest = data?.events.at(-1);
  const complete = reports.filter(r => !r.incomplete).length;
  const connected = view.status === "Online";
  return <>
    <div className="communication-status">
      <div role="status">
        <span>Information feed</span>
        <strong>{connected ? status ?? (error ? "Unavailable" : "Loading…") : view.status}</strong>
      </div>
      <div className="signal-bars" aria-hidden="true"><i /><i /><i /><i /></div>
    </div>
    <div className="uncertainty">
      <span>Complete reports</span>
      <strong>{complete} / {reports.length}</strong>
      <div className="progress">
        <div style={{ width: (reports.length ? 100 * complete / reports.length : 0) + "%" }} />
      </div>
    </div>
    <h3 className="section-title" aria-live="polite">Intelligence ({reports.length})</h3>
    {error ? <p role="alert">{error} <button className="primary-button" onClick={reload}>Retry</button></p>
      : !data ? <p className="empty">Loading reports…</p>
      : !reports.length ? <p className="empty">No reports available.</p>
      : <div className={styles.list}>{reports.map(report =>
        <ReportCard key={report.id} report={report} storageKey={"cx-read:" + profile.id + ":" + id + ":"} />)}</div>}
    {latest && <p className="event-log">Latest update · {latest.type.replaceAll("_", " ")} · {time(latest.occurredAt)}</p>}
  </>;
}
