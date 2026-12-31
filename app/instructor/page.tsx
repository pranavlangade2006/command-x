"use client";

import { useEffect, useState } from "react";
import Sidebar from "@/components/Sidebar";
import { useExerciseRoom } from "@/components/Live";
import { useProfile } from "@/components/Session";
import { useSnapshot } from "@/components/Feed";
import { Countdown, DecisionMonitor, useCountdown } from "@/components/Decisions";
import { SimulationControls, SimulationPresets, ActivityLog } from "@/components/SimulationControls";
import { monitor, participants } from "@/lib/feeds";
import { time } from "@/lib/management";
import feedStyles from "@/components/feed.module.css";
import { Feedback, Manager, useWorkspace } from "@/components/Manager";
import ExerciseEditor, { transition } from "@/components/ExerciseEditor";
import ScenarioEditor from "@/components/ScenarioEditor";
import styles from "@/components/management.module.css";

export default function Instructor() {
  const w = useWorkspace(true);
  const profile = useProfile();
  const [scenarioId, setScenarioId] = useState("");
  const [exerciseId, setExerciseId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"library" | "exercise" | null>(null);
  const [difficulty, setDifficulty] = useState("");
  const scenarios = w.scenarios.filter(s => !difficulty || s.difficulty === difficulty);
  const active = w.exercises.find(e => ["RUNNING", "PAUSED"].includes(e.status) &&
    (profile.role === "ADMIN" || e.instructorId === profile.id));
  const selected = scenarios.find(s => s.id === scenarioId) ??
    scenarios.find(s => s.id === active?.scenario.id) ?? scenarios[0];
  const current = exerciseId === null
    ? (!scenarioId && !difficulty ? active : undefined) ??
      w.exercises.find(e => e.scenario.id === selected?.id && !["CANCELLED", "COMPLETED"].includes(e.status))
    : w.exercises.find(e => e.id === exerciseId);
  const presence = useExerciseRoom(current?.id);
  const countdown = useCountdown(current);
  const running = current && ["RUNNING", "PAUSED"].includes(current.status);
  useEffect(() => {
    // Keep the same log visible after a live completion, even with more sessions scheduled.
    if (exerciseId === null && current && running) {
      setExerciseId(current.id);
      setScenarioId(current.scenario.id);
    }
  }, [exerciseId, current, running]);
  const monitoring = w.exercises.filter(e => !["CANCELLED", "COMPLETED"].includes(e.status));
  const owner = current && (profile.role === "ADMIN" || current.instructorId === profile.id);
  const activity = useSnapshot(owner ? current.id : undefined, current?.version ?? 0, monitor, "manager");
  const roster = useSnapshot(current?.id, current?.version ?? 0, participants, "roster");
  function choose(id: string) {
    setExerciseId(id);
    const chosen = w.exercises.find(e => e.id === id);
    if (chosen) { setScenarioId(chosen.scenario.id); setDifficulty(""); }
  }

  return (
    <div className="app-shell">
      <Sidebar />

      <main className={`main ${feedStyles.page}`}>
        <header className="topbar">
          <div>
            <p className="eyebrow">INSTRUCTOR MODE</p>
            <h1>Instructor Dashboard</h1>
            <p className="muted">
              {current ? <span data-exercise-status={current.status}>
                {current.status === "SCHEDULED" ? "Waiting lobby" : current.status} / {presence?.online ?? 0} of {current.participantCount} online
              </span> : "Configure and monitor training exercises"}
            </p>
          </div>

          <div className={styles.actions}>
            {current && <Countdown seconds={countdown} />}
            <button className="primary-button" onClick={() => setDialog("library")}>Scenarios</button>
            <button className="primary-button" onClick={() => setDialog("exercise")}>Exercises</button>
            <button className={running ? "danger-button" : "primary-button"} disabled={w.busy}
              onClick={() => {
                if (!current || current.status === "DRAFT") setDialog("exercise");
                else if (running) transition(w, current, "complete");
                else if (current.status === "SCHEDULED") transition(w, current, "start");
                else { setExerciseId(""); setDialog("exercise"); }
              }}>
              {running ? "Stop Exercise" : "Start Exercise"}
            </button>
          </div>
        </header>

        {dialog ? <Manager title={dialog === "library" ? "Scenario library" : "Manage exercises"}
          workspace={w} close={() => { w.setError(""); setDialog(null); }}>
          {dialog === "library" ? <ScenarioEditor workspace={w} initial={selected?.id ?? ""}
            select={id => { setScenarioId(id); setDifficulty(""); setExerciseId(null); }} />
          : <ExerciseEditor key={current ? current.id + current.version : "new"}
            workspace={w} current={current} scenarioId={selected?.id ?? ""}
            select={choose} />}
        </Manager> : <Feedback workspace={w} />}

        <div className="dashboard-grid">
          <section className="panel">
            <h2>Scenario Configuration</h2>

            <label className="field-label" htmlFor="scenario">Scenario</label>
            <select id="scenario" value={selected?.id ?? ""} onChange={event => {
              setScenarioId(event.target.value); setExerciseId(null);
            }}>
              {!scenarios.length && <option value="">No matching scenarios</option>}
              {scenarios.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
            </select>

            <label className="field-label" htmlFor="difficulty">Difficulty</label>
            <select id="difficulty" value={difficulty} onChange={event => {
              setDifficulty(event.target.value); setExerciseId(null);
            }}>
              <option value="">All difficulties</option>
              <option value="EASY">Easy</option>
              <option value="MEDIUM">Medium</option>
              <option value="HARD">Hard</option>
            </select>

            {!!w.exercises.length && <>
              <label className="field-label" htmlFor="monitored">Selected exercise</label>
              <select id="monitored" value={current?.id ?? ""} onChange={e => choose(e.target.value)}>
                <option value="">Choose an exercise</option>
                {w.exercises.map(e => <option value={e.id} key={e.id}>
                  {e.scenario.title} · {e.status} · {time(e.scheduledAt)}
                </option>)}
              </select>
            </>}
            {activity.error ? <p role="alert">{activity.error} <button className="primary-button" onClick={activity.reload}>Retry</button></p>
              : current && owner && activity.data
                ? <SimulationControls key={current.id} exercise={current} workspace={w} monitor={activity.data} people={roster.data ?? []} />
                : <><SimulationPresets />{current && <p className="empty">
                  {owner ? "Loading controls…" : "Only the exercise owner or an administrator can manage this feed."}
                </p>}</>}
          </section>

          <section className="panel">
            <h2>Trainee Monitoring</h2>
            {current && <div className={feedStyles.summary}>
              <strong>{current.scenario.title} · {current.status}</strong>
              {roster.error && <p role="alert">{roster.error} <button onClick={roster.reload}>Retry</button></p>}
              <div className={feedStyles.list}>
                {roster.data?.map(person => <div key={person.id} className={styles.row}>
                  {person.displayName}
                  <span>{!presence ? w.view.status === "Online" ? "Connecting" : w.view.status :
                    presence.onlineIds?.includes(person.id) ? "Online" : "Offline"}</span>
                </div>)}
              </div>
            </div>}

            {owner && <DecisionMonitor key={current.id} exercise={current} />}
            {!w.loading && !monitoring.length && <p className="empty">No open exercises.</p>}
            {monitoring.map(exercise => {
              const filled = Math.round(exercise.participantCount / exercise.scenario.capacity * 100);
              const open = () => {
                setExerciseId(exercise.id); setScenarioId(exercise.scenario.id);
                setDifficulty(""); setDialog("exercise");
              };
              return (
                <div className={`monitor-row ${styles.clickable}`} key={exercise.id} role="button"
                  tabIndex={0} onClick={open} onKeyDown={event => {
                    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); }
                  }}>
                  <div>
                    <strong>{exercise.scenario.title}</strong>
                    <span>{exercise.participantCount} {exercise.participantCount === 1 ? "trainee" : "trainees"}{current?.id === exercise.id && presence
                      ? " / " + presence.online + " online" : ""}</span>
                  </div>

                  <div className="progress-wrap" title="Participant capacity used">
                    <div className="progress">
                      <div style={{ width: `${filled}%` }} />
                    </div>
                    <small>{filled}%</small>
                  </div>

                  <span className={`badge ${exercise.status === "RUNNING" ? "active" : "standby"}`}>
                    {exercise.status}
                  </span>
                </div>
              );
            })}
          </section>
        </div>

        <section className="panel">
          <h2>Injected Events</h2>

          {owner && activity.data ? <ActivityLog monitor={activity.data} people={roster.data ?? []} />
            : <p className="empty">No events to display.</p>}
        </section>
      </main>
    </div>
  );
}
