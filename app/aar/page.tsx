"use client";

import { useEffect, useState } from "react";
import Sidebar from "@/components/Sidebar";
import { useProfile } from "@/components/Session";
import { all, api, apiResponse, time, type Exercise, type List } from "@/lib/management";
import type { Report, Review, Revision } from "@/shared/reviews";
import { ReviewBody, Statistics } from "./review";
import styles from "./review.module.css";

type Preview = Pick<Review, "title" | "participants" | "teams" | "stats" | "audience" | "label">;
type Completed = Exercise & { endedAt: string | null };

export default function AAR() {
  const profile = useProfile();
  const [exercises, setExercises] = useState<Completed[]>();
  const [selected, select] = useState("");
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    setError(false);
    all<Completed>("exercises?status=COMPLETED").then(result => {
      if (active) setExercises(result.items.filter(e => profile.role !== "INSTRUCTOR" || e.instructorId === profile.id));
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [profile.id, profile.role, attempt]);
  const current = exercises?.find(e => e.id === selected) ?? exercises?.[0];
  return <div className="app-shell">
    <Sidebar />
    <main className={`main ${styles.page}`}>
      {current ? <Workspace key={current.id} exercise={current} exercises={exercises!} select={select} /> :
        <><Header />
          {error ? <p role="alert">Could not load exercises. <button className="primary-button"
            onClick={() => retry(n => n + 1)}>Retry</button></p> :
            <p className="panel">{exercises ? "No completed exercises available." : "Loading completed exercises…"}</p>}
        </>}
    </main>
  </div>;
}

function Header({ download, busy }: { download?: () => void; busy?: boolean }) {
  return <header className="topbar">
    <div>
      <p className="eyebrow">AFTER ACTION REVIEW</p>
      <h1>AAR Reports</h1>
      <p className="muted">Training exercise performance analysis</p>
    </div>
    <button className="primary-button" onClick={download} disabled={!download || busy}>Export PDF</button>
  </header>;
}

function Workspace({ exercise, exercises, select }: {
  exercise: Completed; exercises: Completed[]; select: (id: string) => void;
}) {
  const { role, id } = useProfile();
  const path = "reviews/" + exercise.id;
  const [directory, setDirectory] = useState<Preview>();
  const [scope, setScope] = useState(role === "TRAINEE" ? "PERSONAL:" + id : "EXERCISE");
  const [attempt, retry] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setError("");
    api<Preview>(path + "/statistics").then(r => { if (active) setDirectory(r); })
      .catch(() => { if (active) setError("Unable to load exercise statistics."); });
    return () => { active = false; };
  }, [attempt, path]);
  const selector = <div className={styles.selector}>
    <label>Completed exercise
      <select value={exercise.id} onChange={event => select(event.target.value)}>
        {exercises.map(e => <option key={e.id} value={e.id}>
          {e.scenario?.title ?? "Untitled exercise"} · {time(e.endedAt)}
        </option>)}
      </select>
    </label>
    {role !== "TRAINEE" && <label>Report scope
      <select value={scope} onChange={event => setScope(event.target.value)}>
        <option value="EXERCISE">Whole exercise</option>
        {directory?.teams.map(t => <option key={t.id} value={"GROUP:" + t.id}>Team · {t.name}</option>)}
        {directory?.participants.map(p => <option key={p.id} value={"PERSONAL:" + p.id}>Individual · {p.name}</option>)}
      </select>
    </label>}
  </div>;
  if (!directory) return <><Header />{selector}{error ? <p role="alert">{error} <button className="primary-button"
    onClick={() => retry(n => n + 1)}>Retry</button></p> : <p role="status">Loading statistics…</p>}</>;
  return <ReviewPanel key={scope} path={path} scope={scope} directory={directory} selector={selector} />;
}

function ReviewPanel({ path, scope, directory, selector }: {
  path: string; scope: string; directory: Preview; selector: React.ReactNode;
}) {
  const [kind, value] = scope.split(":");
  const param = kind === "GROUP" ? "teamId" : "participantId";
  const query = value ? param + "=" + value : "";
  const [preview, setPreview] = useState<Preview | undefined>(directory.audience === scope ? directory : undefined);
  const [report, setReport] = useState<Report>();
  const [history, setHistory] = useState<List<Revision>>();
  const [page, setPage] = useState(1);
  const [attempt, retry] = useState(0);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const base = path + "/reports";
  const pageUrl = base + "?limit=5&page=" + page + (query ? "&" + query : "");
  useEffect(() => {
    let active = true;
    setBusy("Loading review…");
    setError("");
    Promise.all([
      directory.audience === scope ? directory : api<Preview>(path + "/statistics?" + query),
      api<List<Revision>>(pageUrl),
    ]).then(([stats, rows]) => {
      if (active) { setPreview(stats); setHistory(rows); }
    }).catch(() => { if (active) setError("Could not synchronize review data."); })
      .finally(() => { if (active) setBusy(""); });
    return () => { active = false; };
  }, [directory, path, query, scope, pageUrl, attempt]);
  const run = async (label: string, work: () => Promise<void>) => {
    setError(""); setBusy(label);
    try { await work(); }
    catch { setError("Unable to complete the request. Check your access and try again."); }
    finally { setBusy(""); }
  };
  const download = report && (() => run("Preparing PDF…", async () => {
    const response = await apiResponse(base + "/" + report.id + "/pdf");
    if (!response.headers.get("content-type")?.startsWith("application/pdf")) throw new Error();
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.download = "Command-X-AAR-" + report.id + ".pdf";
    link.href = url;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }));
  const show = async (id: string) => {
    const saved = await api<Report>(base + "/" + id);
    setReport(saved);
  };
  const generate = () => run("Generating review…", async () => {
    const revision = await api<Revision>(base, "POST", value ? { [param]: value } : {});
    await show(revision.id);
    setPage(1);
    retry(n => n + 1);
  });
  const review = report?.snapshot ?? preview;
  return <>
    <Header download={download} busy={!!busy} />
    <section className={`panel ${styles.controls}`}>
      {selector}
      <button className="primary-button" disabled={!!busy || !preview} onClick={generate}>Generate AAR</button>
    </section>
    {busy && <p role="status">{busy}</p>}
    {error && <p role="alert">{error} <button className="primary-button" onClick={() => retry(n => n + 1)}>Refresh</button></p>}
    {report && report.audience !== scope && <p role="status">Viewing a saved {report.audience.startsWith("GROUP:") ? "team" : "individual"} report for {report.snapshot.label}. Generate AAR uses the selected scope.</p>}
    {review && <>
      <Statistics review={review} />
      {report ? <ReviewBody key={report.id} report={report} /> :
        <p className="panel">Generate a report or open a saved version to review the timeline, reflections and PDF.</p>}
    </>}
    <section className={`panel ${styles.block}`}>
      <h2>Report history</h2>
      {history?.total === 0 && <p className="muted">No saved reports for this selection.</p>}
      {history?.items.map(r => <div className={styles.row} key={r.id}>
        <span>{r.audience === "EXERCISE" ? "Whole exercise" : directory.teams.find(t => r.audience === "GROUP:" + t.id)?.name
          ?? directory.participants.find(p => r.audience === "PERSONAL:" + p.id)?.name ?? "Individual"}
          {" · "}v{r.version} · {time(r.generatedAt)}</span>
        <button className="primary-button" disabled={!!busy} onClick={() => run("Opening report…", () => show(r.id))}>Open</button>
      </div>)}
      {history && history.total > 5 && <div className={styles.row}>
        <button className="primary-button" disabled={page === 1 || !!busy} onClick={() => setPage(page - 1)}>Previous</button>
        Page {page} of {Math.ceil(history.total / 5)}
        <button className="primary-button" disabled={page * 5 >= history.total || !!busy} onClick={() => setPage(page + 1)}>Next</button>
      </div>}
    </section>
  </>;
}
