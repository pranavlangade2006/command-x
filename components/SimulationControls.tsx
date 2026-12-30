"use client";

import { useRef, useState, type FormEvent } from "react";
import { api, localTime, time, type Exercise, type Member } from "@/lib/management";
import { modes, simulation, type Mode, type Monitor, type Rule } from "@/lib/feeds";
import { Manager, type Workspace } from "./Manager";
import styles from "./management.module.css";
import feedStyles from "./feed.module.css";

type Props = {
  exercise: Exercise; workspace: Workspace; monitor: Monitor; people: Member[];
};
type Edit = Props & { close: () => void };

function read(form: FormData, name: string) {
  return String(form.get(name) ?? "").trim();
}
function date(form: FormData, name: string) {
  const value = read(form, name);
  return value ? new Date(value).toISOString() : null;
}

function Configure({ exercise, workspace: w, monitor, initial, close }: Edit & { initial: Mode }) {
  const prior = monitor.feed.configuration;
  const [mode, setMode] = useState(initial);
  const path = simulation(exercise.id);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const sources = read(form, "sources").split("\n").map(s => s.trim()).filter(Boolean);
    const startsAt = date(form, "start");
    const endsAt = date(form, "end");
    if (endsAt && ((startsAt && startsAt >= endsAt) || Date.parse(endsAt) <= Date.now())) {
      return w.setError("Choose a future end time after the start.");
    }
    if (!sources.length || sources.length > 32 || new Set(sources).size !== sources.length ||
      sources.some(s => s.length > 80)) return w.setError("Enter 1–32 unique sources, up to 80 characters each.");
    const enabled = form.has("enabled");
    if (!confirm("Save " + modes[mode] + " for " + exercise.scenario.title + "?")) return;
    if (await w.run(() => api(path, prior ? "PATCH" : "POST", {
      type: mode, sources, enabled, startsAt, endsAt,
      delayMs: mode === "DELAYED" ? Math.round(Number(form.get("delay")) * 1000) : 0,
      missingProbability: mode === "MISSING" ? Number(form.get("loss")) / 100 : 0,
    }))) close();
  };
  return <form onSubmit={submit}>
    <label>Simulation type
      <select value={mode} onChange={e => setMode(e.target.value as Mode)}>
        {(Object.keys(modes) as Mode[]).map(key => <option key={key} value={key}>{modes[key]}</option>)}
      </select>
    </label>
    <label>Fictional sources (one per line)
      <textarea name="sources" required defaultValue={(prior?.sources ?? sourcesFor(exercise)).join("\n")} />
    </label>
    {mode === "DELAYED" && <label>Delay in seconds
      <input type="number" name="delay" required min="0.001" max="86400" step="0.001"
        defaultValue={prior?.delayMs ? prior.delayMs / 1000 : 30} />
    </label>}
    {mode === "MISSING" && <label>Missing reports (%)
      <input type="number" name="loss" required min="0" max="100" step="any"
        defaultValue={prior?.type === "MISSING" ? prior.missingProbability * 100 : 100} />
    </label>}
    {mode === "CONTRADICTORY" && <p>Include a conflicting account when writing a report from these sources.</p>}
    {mode === "INCOMPLETE" && <p>Recipients will see only the first half of each matching description.</p>}
    <label>Starts (local time, optional)
      <input type="datetime-local" name="start" defaultValue={localTime(prior?.startsAt ?? null)} />
    </label>
    <label>Ends (local time{mode === "UNAVAILABLE" ? ", required" : ", optional"})
      <input type="datetime-local" name="end" required={mode === "UNAVAILABLE"}
        defaultValue={localTime(prior?.endsAt ?? null)} />
    </label>
    <label><input type="checkbox" name="enabled" defaultChecked={prior?.type === initial ? prior.enabled : true} /> Enabled</label>
    <button className="primary-button">Save simulation</button>
  </form>;
}

function sourcesFor(exercise: Exercise, rule?: Rule | null) {
  const values = [...new Set([...(rule?.sources ?? []), ...(exercise.scenario.informationSources ?? [])])]
    .map(s => s.trim()).filter(s => s && s.length <= 80);
  return values.length ? values : ["Exercise bulletin"];
}

function Compose({ exercise, workspace: w, monitor, people, close }: Edit) {
  const rule = monitor.feed.configuration;
  const sources = sourcesFor(exercise, rule);
  const [source, setSource] = useState(sources[0]);
  const [selected, setSelected] = useState<string[]>([]);
  const requests = useRef(new Map<string, string>());
  const sending = useRef(false);
  const conflicting = rule?.active && rule.type === "CONTRADICTORY" && rule.sources.includes(source);
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current) return;
    const form = new FormData(event.currentTarget);
    const title = read(form, "title");
    const content = read(form, "content");
    const alternative = read(form, "alternative") || undefined;
    const releaseAt = date(form, "release") ?? undefined;
    const recipients = people.filter(p => selected.includes(p.id));
    if (!title || !content || (conflicting && (!alternative || alternative === content))) {
      return w.setError("Enter a title, description and a distinct conflicting account when required.");
    }
    if (!recipients.length) return w.setError("Choose at least one recipient.");
    if (releaseAt && Date.parse(releaseAt) <= Date.now()) return w.setError("Choose a future delivery time.");
    if (!confirm((releaseAt ? "Schedule" : "Send") + " this fictional report for " + recipients.length + " recipient(s)?")) return;
    sending.current = true;
    const success = await w.run(async () => {
      for (const { id: recipientId } of recipients) {
        const body = { title, content, source, reliability: read(form, "reliability"), alternative, releaseAt, recipientId };
        const key = JSON.stringify(body);
        const requestId = requests.current.get(key) ?? crypto.randomUUID();
        requests.current.set(key, requestId);
        await api(simulation(exercise.id) + "/reports", "POST", { ...body, requestId });
        // An interrupted group send can retry the remaining recipients without resending successes.
        setSelected(ids => ids.filter(id => id !== recipientId));
      }
    });
    sending.current = false;
    if (success) close();
  };
  return <form onSubmit={send}>
    <label>Title<input required maxLength={180} name="title" /></label>
    <label>Description<textarea required maxLength={4000} name="content" /></label>
    <label>Fictional source<select value={source} onChange={event => setSource(event.target.value)}>
      {sources.map(s => <option key={s}>{s}</option>)}
    </select></label>
    {conflicting && <label>Conflicting account<textarea required maxLength={4000} name="alternative" /></label>}
    <label>Reliability<select name="reliability" defaultValue="MEDIUM">
      <option>LOW</option><option>MEDIUM</option><option>HIGH</option>
    </select></label>
    <label>Deliver no earlier than (local time, optional)
      <input type="datetime-local" step="1" name="release" />
    </label>
    <h3>Recipients</h3>
    <p>Use fictional information only. Each recipient receives an individual copy.</p>
    <label><input type="checkbox" checked={!!people.length && people.every(p => selected.includes(p.id))}
      onChange={e => setSelected(e.target.checked ? people.map(p => p.id) : [])} /> All participants</label>
    <div className={styles.choices}>
      {people.map(person => <label key={person.id}>
        <input type="checkbox" checked={selected.includes(person.id)}
          onChange={e => setSelected(e.target.checked ? [...selected, person.id] : selected.filter(id => id !== person.id))} />
        {" "}{person.displayName}
      </label>)}
    </div>
    {!people.length && <p>No eligible participants.</p>}
    <button className="primary-button" disabled={!selected.length || exercise.status !== "RUNNING"}>Send report</button>
  </form>;
}

export function SimulationPresets({ choose }: { choose?: (mode: Mode) => void }) {
  return <div className="event-grid">
    {(["DELAYED", "MISSING", "CONTRADICTORY", "UNAVAILABLE"] as Mode[]).map(mode =>
      <button key={mode} disabled={!choose} onClick={() => choose?.(mode)}>+ {modes[mode]}</button>)}
  </div>;
}

export function SimulationControls(props: Props) {
  const { workspace: w, exercise, monitor } = props;
  const [dialog, setDialog] = useState<Mode | "report" | null>(null);
  const rule = monitor.feed.configuration;
  const closed = ["CANCELLED", "COMPLETED"].includes(exercise.status);
  const running = exercise.status === "RUNNING";
  const close = () => { w.setError(""); setDialog(null); };
  const command = (action: "enable" | "disable" | "restore") => {
    if (confirm(action === "restore" ? "Restore normal delivery and release simulated holds? Scheduled times still apply."
      : (action === "enable" ? "Enable" : "Disable") + " the simulation for future reports?")) {
      w.run(() => api(simulation(exercise.id) + "/" + action, "POST", {}));
    }
  };
  return <>
    <SimulationPresets choose={closed || w.busy ? undefined : setDialog} />
    <p className={feedStyles.summary} role="status">
      Feed · {monitor.feed.status} {rule && <> / {modes[rule.type]} · {rule.enabled ? "Enabled" : "Disabled"}
        {rule.type === "DELAYED" && " · " + rule.delayMs / 1000 + " s"}
        {rule.type === "MISSING" && " · " + Math.round(rule.missingProbability * 100) + "% missing"}
        <br />{rule.sources.join(" · ")}
        {rule.startsAt && " · From " + time(rule.startsAt)}{rule.endsAt && " · Until " + time(rule.endsAt)}</>}
    </p>
    {!closed && <div className={styles.actions}>
      <button className="primary-button" disabled={w.busy} onClick={() => setDialog(rule?.type ?? "NORMAL")}>Configure</button>
      <button className="primary-button" disabled={!running || w.busy} onClick={() => setDialog("report")}>New report</button>
      {rule && <>
        <button className="primary-button" disabled={w.busy} onClick={() => command(rule.enabled ? "disable" : "enable")}>
          {rule.enabled ? "Disable" : "Enable"}
        </button>
        <button className="primary-button" disabled={!running || w.busy} onClick={() => command("restore")}>Restore normal delivery</button>
      </>}
    </div>}
    {dialog && !closed && <Manager workspace={w} title={dialog === "report" ? "New fictional report" : "Configure simulation"} close={close}>
      <p>{exercise.scenario.title} · {exercise.status}</p>
      {dialog === "report" ? <Compose {...props} close={close} /> : <Configure {...props} initial={dialog} close={close} />}
    </Manager>}
  </>;
}

export function ActivityLog({ monitor, people }: Pick<Props, "monitor" | "people">) {
  const { reports, events } = monitor;
  const titles = new Map(reports.map(r => [r.id, r.title]));
  const users = new Map(people.map(p => [p.id, p.displayName]));
  return <>
    <p className={feedStyles.summary} aria-live="polite">{reports.length} created · {reports.filter(r => r.deliveryStatus === "DELIVERED").length} delivered · {reports.filter(r => r.deliveryStatus === "PENDING").length} pending</p>
    <div className={feedStyles.list}>
      {!reports.length && <p className="empty">No reports created yet.</p>}
      {reports.map(report => <details className="event-log" key={report.id}>
        <summary><span>{report.deliveryStatus}</span>{time(report.createdAt)} · {report.title} · {users.get(report.recipientId) ?? "Former participant"}</summary>
        <p>{report.source} · {report.reliability} · Scheduled {time(report.scheduledAt)}
          {report.deliveredAt && " · Delivered " + time(report.deliveredAt)}</p>
        <p>{report.content}</p>
        {report.alternative && <p>Conflicting account: {report.alternative}</p>}
        {report.delivery && <p>Delivered copy: {report.delivery.message}</p>}
      </details>)}
    </div>
    <h3 className="section-title">Simulation history</h3>
    <div className={feedStyles.list}>
      {!events.length && <p className="empty">No events injected yet.</p>}
      {events.map(event => <div className="event-log" key={event.id}>
        <span>{time(event.occurredAt)}</span>{event.type.slice(4).replaceAll("_", " ")}
        {event.payload?.reportId && " · " + (titles.get(event.payload.reportId) ?? "Report")}
        {event.payload?.type && " · " + modes[event.payload.type]}
        {event.payload?.status && " · " + event.payload.status}
      </div>)}
    </div>
  </>;
}
