"use client";

import { useEffect, useState } from "react";
import { Countdown, DecisionPanel, useCountdown } from "@/components/Decisions";
import Sidebar from "@/components/Sidebar";
import { useProfile } from "@/components/Session";
import { useExerciseRoom } from "@/components/Live";
import { Feedback, useWorkspace } from "@/components/Manager";
import { TrainingReports } from "@/components/Feed";
import { time } from "@/lib/management";
import styles from "@/components/feed.module.css";

export default function Training() {
  const { role } = useProfile();
  const w = useWorkspace(false, true);
  const [selected, setSelected] = useState("");
  const exercises = role === "TRAINEE" ? w.exercises : [];
  const current = exercises.find(e => e.id === selected)
    ?? exercises.find(e => ["RUNNING", "PAUSED"].includes(e.status))
    ?? exercises.find(e => e.status === "SCHEDULED") ?? exercises[0];
  useExerciseRoom(current?.id);
  const countdown = useCountdown(current);
  useEffect(() => {
    if (current && ["RUNNING", "PAUSED"].includes(current.status)) setSelected(current.id);
  }, [current]);

  return (
    <div className="app-shell">
      <Sidebar />

      <main className={`main ${styles.page}`}>
        <header className="topbar">
          <div>
            <p className="eyebrow">TRAINEE MODE</p>
            <h1>Training Dashboard</h1>
            <p className="muted">{current ? "Scenario: " + current.scenario.title :
              w.loading ? "Loading exercises…" : "No assigned exercises"}</p>
          </div>
          {exercises.length > 1 && <select className={styles.picker} aria-label="Training exercise"
            value={current?.id ?? ""} onChange={event => setSelected(event.target.value)}>
            {exercises.map(e => <option key={e.id} value={e.id}>
              {e.scenario.title} · {e.status} · {time(e.scheduledAt)}
            </option>)}
          </select>}
          <Countdown seconds={countdown} />
        </header>
        {w.error && <Feedback workspace={w} />}

        <div className="training-layout">
          <section className="panel map-panel">
            <div className="panel-header">
              <div>
                <h2>Situation Overview</h2>
                <p>Training map — synthetic environment</p>
              </div>

              <span className={`badge ${current?.status === "RUNNING" ? "active" : "standby"}`}>
                {current?.status ?? "IDLE"}
              </span>
            </div>

            <div className="fake-map">
              <div className="map-grid" />

              <div className="map-point point-a">A</div>
              <div className="map-point point-b">B</div>
              <div className="map-point point-c">C</div>

              <div className="map-center">
                TRAINING<br />AREA
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <div>
                <h2>Communication</h2>
                <p>Current system status</p>
              </div>
            </div>

            {current ? <TrainingReports key={current.id} exercise={current} /> :
              <p className="empty">{w.loading ? "Loading…" : "Reports appear here when you have an assignment."}</p>}
          </section>
        </div>

        {current && <DecisionPanel key={current.id} exercise={current} seconds={countdown} />}
      </main>
    </div>
  );
}
