"use client";

import { useEffect, useState } from "react";
import { api, localTime, time, type Directory, type Exercise, type History, type Member } from "@/lib/management";
import type { Workspace } from "./Manager";
import styles from "./management.module.css";

const actions: Record<string, string[]> = {
  DRAFT: ["cancel"], SCHEDULED: ["start", "cancel"], RUNNING: ["pause", "complete", "cancel"],
  PAUSED: ["resume", "complete", "cancel"],
};

export function transition(w: Workspace, exercise: Exercise, action: string) {
  if (!confirm(action[0].toUpperCase() + action.slice(1) + " this exercise?")) return;
  w.run(async () => {
    try {
      await api("exercises/" + exercise.id + "/" + action, "POST", { version: exercise.version });
    } finally {
      await w.reload();
    }
  });
}

export default function ExerciseEditor({ workspace: w, scenarioId, current, select }: {
  workspace: Workspace; scenarioId: string; current?: Exercise; select: (id: string) => void;
}) {
  const [scenario, setScenario] = useState(scenarioId);
  const [teams, setTeams] = useState<string[]>(current?.teamIds ?? []);
  const [members, setMembers] = useState<Member[]>([]);
  const [participants, setParticipants] = useState<Member[]>([]);
  const [history, setHistory] = useState<History[]>([]);
  const [requestId] = useState(() => crypto.randomUUID());
  const { run } = w;
  const editable = !current || ["SCHEDULED", "DRAFT"].includes(current.status);
  const published = w.scenarios.filter(s => s.status === "PUBLISHED");
  const chosen = current?.scenario ?? published.find(s => s.id === scenario);
  const path = "exercises/" + current?.id;
  const presence = current && w.view.presence["exercise:" + current.id];

  useEffect(() => {
    let active = true;
    run(async () => {
      const [directories, people, log] = await Promise.all([
        editable ? Promise.all(teams.map(id => api<Directory>("teams/" + id))) : [],
        current ? api<Member[]>(path + "/participants") : [],
        current ? api<History[]>(path + "/history") : [],
      ]);
      if (active) {
        const roster = directories.flatMap(t => t.members).filter(m => m.status === "ACTIVE" && m.role === "TRAINEE");
        setMembers([...new Map(roster.map(m => [m.id, m])).values()]);
        setParticipants(people);
        setHistory(log);
      }
    });
    return () => { active = false; };
  }, [teams, run, current, editable, path]);

  return <>
    <label>Exercise
      <select value={current?.id ?? ""} onChange={e => select(e.target.value)}>
        <option value="">New exercise</option>
        {w.exercises.map(e => <option key={e.id} value={e.id}>
          {e.scenario.title} - {e.status} - {time(e.scheduledAt)}
        </option>)}
      </select>
    </label>
    {current && <>
      <p>{current.status} · {time(current.scheduledAt)} · {current.participantCount} / {current.scenario.capacity} participants</p>
      {["RUNNING", "SCHEDULED"].includes(current.status) && current.joinCode &&
        <p>Exercise code <code>{current.joinCode}</code></p>}
      <div className={styles.actions}>
        {actions[current.status]?.map(action =>
          <button key={action} className={action === "cancel" ? "danger-button" : "primary-button"}
            onClick={() => transition(w, current, action)}>{action[0].toUpperCase() + action.slice(1)}</button>)}
      </div>
      <details>
        <summary>Scenario snapshot</summary>
        <p>{current.scenario.description}</p>
        <p>{current.scenario.environment}</p>
        <p>{current.scenario.learningObjectives.join(" · ")}</p>
        <p>{current.scenario.informationSources.join(" · ")}</p>
      </details>
    </>}
    {editable && <form onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const date = String(data.get("date"));
      const when = date ? new Date(date).toISOString() : undefined;
      const participantIds = data.getAll("participantIds");
      const body = current
        ? { version: current.version, participantIds, scheduledAt:
            date === localTime(current.scheduledAt) ? undefined : when }
        : { requestId, teamId: teams[0], additionalTeamIds: teams.slice(1), participantIds,
            scenarioId: scenario, scheduledAt: when };
      run(async () => {
        const saved = await api<Exercise>(current ? path : "exercises", current ? "PATCH" : "POST",
          { ...body, durationSeconds: Number(data.get("durationSeconds")) });
        await w.reload();
        select(saved.id);
      });
    }}>
      {!current && <>
        <label>Published scenario
          <select required value={chosen?.id ?? ""} onChange={event => setScenario(event.target.value)}>
            <option value="">Select a scenario</option>
            {published.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
        </label>
        <h3>Teams</h3>
        {!w.teams.total && <p>Create a team on the Team page first.</p>}
        <div className={styles.choices}>
          {w.teams.items.map(t => <label key={t.id}>
            <input type="checkbox" checked={teams.includes(t.id)} onChange={event =>
              setTeams(event.target.checked ? [...teams, t.id] : teams.filter(id => id !== t.id))} /> {t.name}
          </label>)}
        </div>
      </>}
      <label>Duration (seconds)
        <input key={chosen?.id} name="durationSeconds" type="number" required min={1} max={86400}
          defaultValue={current?.durationSeconds ?? (chosen && chosen.durationMinutes * 60)} />
      </label>
      <label>Schedule (local time)
        <input type="datetime-local" name="date" defaultValue={localTime(current?.scheduledAt ?? null)}
          required={current?.status === "SCHEDULED"} />
      </label>
      {!current && <p>Leave the schedule blank to create a draft.</p>}
      <h3>Assign participants {chosen && "(capacity " + chosen.capacity + ")"}</h3>
      <div className={styles.choices}>
        {members.map(m => <label key={m.id}>
          <input type="checkbox" name="participantIds" value={m.id}
            defaultChecked={participants.some(p => p.id === m.id)} /> {m.displayName}
        </label>)}
        {!members.length && <p>No eligible trainees in the selected teams.</p>}
      </div>
      <button className="primary-button" disabled={!teams.length || !chosen}>
        {current ? "Save configuration" : "Create exercise"}
      </button>
    </form>}
    {current && <section>
      <h3>Participants</h3>
      {!participants.length && <p>No participants yet.</p>}
      {participants.map(p => <p key={p.id}>{p.displayName} · {p.status} / {presence?.onlineIds?.includes(p.id) ? "Online" : "Offline"}</p>)}
      <h3>Exercise history</h3>
      {history.map((item, index) => <p key={index}>{time(item.occurredAt)} · {item.type}</p>)}
    </section>}
  </>;
}
