"use client";

import { useState } from "react";
import Sidebar from "@/components/Sidebar";
import { useExerciseRoom } from "@/components/Live";
import { Feedback, Manager, useWorkspace } from "@/components/Manager";
import ExerciseEditor, { transition } from "@/components/ExerciseEditor";
import ScenarioEditor from "@/components/ScenarioEditor";
import styles from "@/components/management.module.css";

export default function Instructor() {
  const w = useWorkspace(true);
  const [scenarioId, setScenarioId] = useState("");
  const [exerciseId, setExerciseId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"library" | "exercise" | null>(null);
  const [difficulty, setDifficulty] = useState("");
  const scenarios = w.scenarios.filter(s => !difficulty || s.difficulty === difficulty);
  const selected = scenarios.find(s => s.id === scenarioId) ?? scenarios[0];
  const current = exerciseId === null
    ? w.exercises.find(e => e.scenario.id === selected?.id && !["CANCELLED", "COMPLETED"].includes(e.status))
    : w.exercises.find(e => e.id === exerciseId);
  const presence = useExerciseRoom(current?.id);
  const running = current && ["RUNNING", "PAUSED"].includes(current.status);
  const monitoring = w.exercises.filter(e => !["CANCELLED", "COMPLETED"].includes(e.status));
  const [events, setEvents] = useState<string[]>([]);

  function injectEvent(event: string) {
    setEvents((old) => [event, ...old]);
  }

  return (
    <div className="app-shell">
      <Sidebar />

      <main className="main">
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
            select={id => {
              setExerciseId(id);
              const chosen = w.exercises.find(e => e.id === id);
              if (chosen) { setScenarioId(chosen.scenario.id); setDifficulty(""); }
            }} />}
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

            <div className="event-grid">
              {[
                "Communication Delay",
                "Signal Dropout",
                "Conflicting Report",
                "Information Blackout"
              ].map((event) => (
                <button
                  key={event}
                  onClick={() => injectEvent(event)}
                >
                  + {event}
                </button>
              ))}
            </div>
          </section>

          <section className="panel">
            <h2>Trainee Monitoring</h2>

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
                    <span>{exercise.participantCount} trainees{current?.id === exercise.id && presence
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

          {events.length === 0 ? (
            <p className="empty">No events injected yet.</p>
          ) : (
            events.map((event, index) => (
              <div className="event-log" key={index}>
                <span>EVENT</span>
                {event}
              </div>
            ))
          )}
        </section>
      </main>
    </div>
  );
}
