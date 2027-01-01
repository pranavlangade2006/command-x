import { useState } from "react";
import { time } from "@/lib/management";
import type { Report, Review } from "@/shared/reviews";
import styles from "./review.module.css";

function elapsed(ms: number | null) {
  if (ms === null) return "Unavailable";
  if (ms < 60000) return (ms / 1000).toFixed(2) + " s";
  const total = Math.floor(ms / 1000);
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map(n => String(n).padStart(2, "0")).join(":");
}

export function Statistics({ review }: { review: Pick<Review, "stats" | "label" | "participants"> }) {
  const { stats: s, participants, label } = review;
  return <>
    <section className="stats-grid">
      {[["Participation", s.participation === null ? "—" : s.participation + "%"], ["Avg Response", elapsed(s.averageMs)],
        ["Decisions", s.decisions], ["Active duration", elapsed(s.activeMs)]].map(([name, value]) =>
        <div className="stat-card" key={name}><div><span>{name}</span><strong>{value}</strong></div></div>)}
    </section>
    <div className="dashboard-grid">
      <section className="panel">
        <h2>Participation · {label}</h2>
        <p>{s.respondents} of {s.participants} participants submitted decisions.</p>
        <p>Median response {elapsed(s.medianMs)} · {s.samples} timed decisions</p>
        <p className="muted">Response time starts with the exercise and excludes pauses.</p>
        <div className={styles.scroll}>
          {participants.map(u => <div key={u.id} className={styles.row}>
            <strong>{u.name}</strong><span>{u.decisions} submitted · First response {elapsed(u.firstResponseMs)}</span>
          </div>)}
        </div>
      </section>
      <section className="panel">
        <h2>Confidence distribution</h2>
        {s.confidence.map(b => <div key={b.label} className={styles.bar}>
          <span>{b.label}</span>
          <div className="progress"><div style={{ width: (100 * b.count / Math.max(1, s.decisions)) + "%" }} /></div>
          <strong>{b.count}</strong>
        </div>)}
      </section>
    </div>
  </>;
}

function Pager({ length, page, set }: { length: number; page: number; set: (n: number) => void }) {
  if (length <= 10) return null;
  return <div className={styles.row}>
    <button className="primary-button" disabled={!page} onClick={() => set(page - 1)}>Previous</button>
    Page {page + 1} of {Math.ceil(length / 10)}
    <button className="primary-button" disabled={(page + 1) * 10 >= length} onClick={() => set(page + 1)}>Next</button>
  </div>;
}

export function ReviewBody({ report }: { report: Report }) {
  const r = report.snapshot;
  const { decisions, events, reflection: analysis } = r;
  const [page, setPage] = useState(0);
  const [eventPage, setEventPage] = useState(0);
  const references = new Map(decisions.map((d, i) => [d.id, "D" + (i + 1)]));
  const ref = (id: string) => references.get(id) ?? "Source unavailable";
  return <div data-review={report.id}>
    <section className="panel">
      <h2>{r.title} · {r.status}</h2>
      <p>{r.description}</p>
      <p>Started {r.startedAt ? time(r.startedAt) : "unrecorded"} · Completed {r.endedAt ? time(r.endedAt) : "unrecorded"}</p>
      <p>Version {report.version} · Generated {time(report.generatedAt)}</p>
    </section>
    <section className={`panel ${styles.block}`}>
      <h2>Decision Timeline</h2>
      {!decisions.length && <p>No decisions recorded.</p>}
      {decisions.slice(page * 10, page * 10 + 10).map(d =>
        <div className="timeline-item" key={d.id}>
          <strong>{ref(d.id)} · {time(d.at)}</strong>
          <div><b>{d.name} · {d.action}</b>
            <p>{d.rationale ?? "No rationale recorded."}</p>
            <span>Confidence {d.confidence === null ? "unrecorded" : d.confidence + "%"} · Active time {elapsed(d.elapsedMs)}</span>
          </div>
        </div>)}
      <Pager length={decisions.length} page={page} set={setPage} />
    </section>
    <section className={`panel ${styles.block}`}>
      <h2>Communication and exercise history</h2>
      <p>{r.stats.simulations} simulation events · {Object.entries(r.stats.deliveries).map(([k,v]) =>
        v + " " + k.toLowerCase()).join(" · ") || "No report records"}</p>
      {events.slice(eventPage * 10, eventPage * 10 + 10).map(e => <div className="timeline-item" key={e.id}>
        <strong>{time(e.at)}</strong><div><b>{e.type.replaceAll("_", " ")}</b>{e.detail && <p>{e.detail}</p>}</div>
      </div>)}
      <Pager length={events.length} page={eventPage} set={setEventPage} />
    </section>
    <section className={`panel ${styles.block}`}>
      <h2>Reflection summary</h2>
      <p className="muted">Local statistical text analysis · {analysis.method === "fallback" ? "Fallback excerpts" :
        analysis.method === "empty" ? "No written reflections" : "Extracted sentences"} · No generative AI</p>
      {analysis.summary.map(q => <p key={q.decisionId + q.text}>[{ref(q.decisionId)}] {q.text}</p>)}
      {!!analysis.uncertainties.length && <><h3>Explicit uncertainty</h3>
        {analysis.uncertainties.map((q,i) => <p key={i}>[{ref(q.decisionId)}] {q.text}</p>)}</>}
      {(["keywords", "gaps"] as const).map(k => analysis[k].length > 0 && <div key={k}>
        <h3>{k === "gaps" ? "Repeated terms in statements of missing information" : "Keywords"}</h3>
        <p>{analysis[k].map(t => t.term + " (" + t.count + ") [" + t.decisionIds.map(ref).join(", ") + "]").join(" · ")}</p>
      </div>)}
      {!!analysis.questions.length && <h3>Questions for reflection</h3>}
      {analysis.questions.map(q => <p key={q}>{q}</p>)}
    </section>
  </div>;
}
