"use client";

import { useState } from "react";
import { useProfile } from "@/components/Session";
import TeamManager from "@/components/TeamManager";
import { Feedback, useWorkspace } from "@/components/Manager";
import styles from "@/components/management.module.css";
import Sidebar from "@/components/Sidebar";

export default function Team() {
  const workspace = useWorkspace();
  const { teams, view } = workspace;
  const online = new Set(teams.items.flatMap(team =>
    view.presence["team:" + team.id]?.onlineIds ?? []));
  const { role } = useProfile();
  const [dialog, setDialog] = useState<string | null>(null);
  return (
    <div className="app-shell">
      <Sidebar />

      <main className="main">
        <header className="topbar">
          <div>
            <p className="eyebrow">TEAM</p>
            <h1>Team Dashboard</h1>
            <p className="muted">Current team coordination status</p>
          </div>
          <button className="primary-button" onClick={() => setDialog("")}>
            {role === "TRAINEE" ? "Teams and exercises" : "Manage teams"}
          </button>
        </header>
        {dialog !== null && <TeamManager initial={dialog} workspace={workspace}
          close={() => { workspace.setError(""); setDialog(null); }} />}

        <div className="stats-grid">
          <div className="stat-card">
            <div>
              <span>Teams</span>
              <strong>{teams.total}</strong>
            </div>
          </div>

          <div className="stat-card">
            <div>
              <span>Members</span>
              <strong>{teams.memberCount ?? 0}</strong>
            </div>
          </div>

          <div className="stat-card">
            <div>
              <span title="Distinct trainees connected now">Online</span>
              <strong data-online-count>{view.status === "Online" ? online.size : "-"}</strong>
            </div>
          </div>
        </div>

        <section className="panel">
          <h2>Team Members</h2>

          {dialog === null && <Feedback workspace={workspace} />}
          {!workspace.loading && !teams.total && <p className="empty">No teams yet.</p>}
          {teams.items.map((team) => (
            <div className={`team-row large ${styles.clickable}`} key={team.id} role="button" tabIndex={0}
              onClick={() => setDialog(team.id)} onKeyDown={event => {
                if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setDialog(team.id); }
              }}>
              <div className="avatar">{team.name.charAt(0)}</div>

              <div className="team-info">
                <strong>{team.name}</strong>
                <span>{team._count.members} members / {view.presence["team:" + team.id]?.online ?? 0} online</span>
              </div>

              <span className={`badge ${team.status.toLowerCase()}`}>
                {team.status}
              </span>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
