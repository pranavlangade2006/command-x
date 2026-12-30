"use client";

import { useEffect, useState, type FormEvent } from "react";
import { all, api, time, type Directory, type Exercise, type Member, type Team } from "@/lib/management";
import { useExerciseRoom, useLive } from "./Live";
import { useProfile } from "./Session";
import { Manager, type Workspace } from "./Manager";
import styles from "./management.module.css";

function Assignment({ exercise, leave }: { exercise: Exercise; leave: () => void }) {
  const [open, setOpen] = useState(false);
  const active = !["COMPLETED", "CANCELLED"].includes(exercise.status);
  const presence = useExerciseRoom(open && active ? exercise.id : undefined);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{exercise.scenario.title} · {exercise.status}</summary>
    {presence && <p role="status">
      {exercise.status === "SCHEDULED" ? "Waiting lobby" : exercise.status} / {presence.online} of {exercise.participantCount} online
    </p>}
    <p>{time(exercise.scheduledAt)} · {exercise.scenario.durationMinutes} minutes</p>
    <p>{exercise.scenario.description}</p>
    <p>{exercise.scenario.learningObjectives.join(" · ")}</p>
    {active && <button className="danger-button" onClick={leave}>Leave exercise</button>}
  </details>;
}

export default function TeamManager({ initial, workspace: w, close }: {
  initial: string; workspace: Workspace; close: () => void;
}) {
  const profile = useProfile();
  const trainee = profile.role === "TRAINEE";
  const [selected, setSelected] = useState(initial);
  const [team, setTeam] = useState<Directory>();
  const [teachers, setTeachers] = useState<Member[]>([]);
  const [invite, setInvite] = useState<{ code: string; expiresAt: string }>();
  const [filter, setFilter] = useState("");
  const { run } = w;
  const { client, view } = useLive();
  const presence = view.presence["team:" + selected];
  useEffect(() => {
    if (!selected) return;
    let current = true;
    const unsubscribe = client.subscribe(signal => {
      if (signal.kind !== "reload" || (signal.teamId && signal.teamId !== selected)) return;
      api<Directory>("teams/" + selected)
        .then(data => { if (current) setTeam(data); })
        .catch(() => { if (current) setSelected(""); });
    });
    return () => { current = false; unsubscribe(); };
  }, [client, selected]);

  useEffect(() => {
    if (profile.role === "ADMIN") {
      run(async () => setTeachers((await all<Member>("users?role=INSTRUCTOR&status=ACTIVE")).items));
    }
  }, [profile.role, run]);

  useEffect(() => {
    let current = true;
    setInvite(undefined);
    setTeam(undefined);
    if (selected) run(async () => {
      const data = await api<Directory>("teams/" + selected);
      if (current) setTeam(data);
    });
    return () => { current = false; };
  }, [selected, run]);

  const refresh = async () => {
    await w.reload();
    if (selected) setTeam(await api<Directory>("teams/" + selected));
  };

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name")).trim();
    const instructorId = form.get("instructorId") || undefined;
    const status = form.get("status");
    run(async () => {
      const result = await api<Team>(selected ? "teams/" + selected : "teams",
        selected ? "PATCH" : "POST", { name, instructorId, status });
      await refresh();
      setSelected(result.id);
    });
  }

  function join(event: FormEvent<HTMLFormElement>, type: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = String(new FormData(form).get("code")).trim();
    run(async () => {
      const result = await api<{ teamId?: string }>(type + "/join", "POST", { code });
      form.reset();
      await w.reload();
      if (result.teamId) setSelected(result.teamId);
    });
  }

  function remove(path: string, prompt: string, method = "DELETE") {
    if (!confirm(prompt)) return;
    run(async () => {
      await api(path, method);
      if (path.includes("/members/")) await refresh();
      else { setSelected(""); await w.reload(); }
    });
  }

  return (
    <Manager workspace={w} title={trainee ? "Teams and exercises" : "Manage teams"} close={close}>
      {trainee && ["teams", "exercises"].map(type => {
        const label = type === "teams" ? "team" : "exercise";
        return <form key={type} onSubmit={event => join(event, type)}>
          <label>{label === "team" ? "Team invitation code" : "Exercise code"}
            <input name="code" required maxLength={24} minLength={24} autoComplete="off" />
          </label>
          <button className="primary-button">Join {label}</button>
        </form>;
      })}
      <label>Team
        <select value={selected} onChange={e => setSelected(e.target.value)}>
          <option value="">{trainee ? "Select a team" : "New team"}</option>
          {w.teams.items.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      {!trainee && (!selected || team) && (
        <form key={team?.id ?? "new"} onSubmit={save}>
          <label>Team name<input name="name" required maxLength={100} defaultValue={team?.name} /></label>
          <label>Status<select name="status" defaultValue={team?.status}>
            <option value="ACTIVE">Active</option><option value="STANDBY">Standby</option>
          </select></label>
          {profile.role === "ADMIN" ? (
            <label>Instructor<select name="instructorId" defaultValue={team?.instructorId ?? ""}>
              <option value="">Keep current assignment</option>
              {teachers.map(t => <option value={t.id} key={t.id}>{t.displayName}</option>)}
            </select></label>
          ) : (!team || team.ownerId === profile.id) &&
            <label>Instructor ID (optional)<input name="instructorId" placeholder="Use an active instructor ID" /></label>}
          <div className={styles.actions}>
            <button className="primary-button">{team ? "Save team" : "Create team"}</button>
            {team && <button type="button" className="danger-button"
              onClick={() => remove("teams/" + selected, "Archive this team?")}>Archive team</button>}
          </div>
        </form>
      )}
      {team && <section>
        <h3>Member directory</h3>
        <p>Instructor: {team.instructor?.displayName ?? "Unassigned"}</p>
        {!trainee && <>
          <form onSubmit={event => {
            event.preventDefault();
            const form = event.currentTarget;
            const email = new FormData(form).get("email");
            run(async () => {
              await api("teams/" + selected + "/members", "POST", { email });
              form.reset();
              await refresh();
            });
          }}>
            <label>Trainee email<input type="email" name="email" required /></label>
            <div className={styles.actions}>
              <button className="primary-button">Add member</button>
              <button type="button" className="primary-button" onClick={() => run(async () => {
                setInvite(await api("teams/" + selected + "/invitations", "POST", {}));
              })}>Create invitation</button>
            </div>
          </form>
          {invite && <p>Single-use invitation <code>{invite.code}</code><br />Expires {time(invite.expiresAt)}</p>}
        </>}
        {team.members.length ? <label>Find member<input type="search" value={filter}
          onChange={e => setFilter(e.target.value)} /></label> : <p>No members yet.</p>}
        {team.members.filter(m => m.displayName.toLowerCase().includes(filter.toLowerCase())).map(member =>
          <div className={styles.row} key={member.id}>
            <span>{member.displayName} · {member.status} / {presence?.onlineIds?.includes(member.id) ? "Online" : "Offline"}</span>
            {!trainee && <button className="danger-button" onClick={() =>
              remove("teams/" + selected + "/members/" + member.id, "Remove this member?")}>Remove</button>}
          </div>)}
        {trainee && <button className="danger-button" onClick={() =>
          remove("teams/" + selected + "/leave", "Leave this team?", "POST")}>Leave team</button>}
      </section>}
      {trainee && <section>
        <h3>Assigned exercises</h3>
        {!w.exercises.length && <p>No assigned exercises.</p>}
        {w.exercises.map(e => <Assignment key={e.id} exercise={e}
          leave={() => remove("exercises/" + e.id + "/leave", "Leave this exercise?", "POST")} />)}
      </section>}
    </Manager>
  );
}
