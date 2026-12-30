"use client";

import { useState } from "react";
import { api, type Scenario } from "@/lib/management";
import { useProfile } from "./Session";
import type { Workspace } from "./Manager";
import styles from "./management.module.css";

export default function ScenarioEditor({ workspace: w, initial, select }: {
  workspace: Workspace; initial: string; select: (id: string) => void;
}) {
  const [id, setId] = useState(initial);
  const profile = useProfile();
  const current = w.scenarios.find(s => s.id === id);
  const canEdit = !current || profile.role === "ADMIN" || current.authorId === profile.id;
  function update(result?: Scenario) {
    setId(result?.id ?? "");
    select(result?.id ?? "");
  }

  function change(action: "publish" | "duplicate" | "archive") {
    if (action !== "duplicate" && !confirm(action === "archive" ? "Archive this scenario?" : "Publish this scenario?")) return;
    w.run(async () => {
      const archive = action === "archive";
      const result = await api<Scenario>("scenarios/" + id + (archive ? "" : "/" + action), archive ? "DELETE" : "POST");
      await w.reload();
      update(archive ? undefined : result);
    });
  }

  return <>
    <label>Library scenario
      <select value={id} onChange={e => setId(e.target.value)}>
        <option value="">New scenario</option>
        {w.scenarios.map(s => <option key={s.id} value={s.id}>{s.title} - {s.status}</option>)}
      </select>
    </label>
    {current && <div className={styles.actions}>
      <button className="primary-button" onClick={() => change("duplicate")}>Duplicate</button>
      {canEdit && current.status === "DRAFT" &&
        <button className="primary-button" onClick={() => change("publish")}>Publish</button>}
      {canEdit && <button className="danger-button" onClick={() => change("archive")}>Archive</button>}
    </div>}
    <form key={id} onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const lines = (key: string) => String(data.get(key)).split("\n").map(v => v.trim()).filter(Boolean);
      const payload = {
        ...Object.fromEntries(data), capacity: Number(data.get("capacity")),
        durationMinutes: Number(data.get("durationMinutes")),
        informationSources: lines("informationSources"), learningObjectives: lines("learningObjectives"),
      };
      if (current?.status === "PUBLISHED" && !confirm("Save as draft? Existing exercises keep their original version.")) return;
      w.run(async () => {
        const saved = await api<Scenario>(id ? "scenarios/" + id : "scenarios", id ? "PATCH" : "POST", payload);
        await w.reload();
        update(saved);
      });
    }}>
      <fieldset disabled={!canEdit}>
        <label>Title<input name="title" required maxLength={150} defaultValue={current?.title} /></label>
        <label>Description<textarea name="description" required maxLength={5000} defaultValue={current?.description} /></label>
        <label>Learning objectives (one per line)<textarea name="learningObjectives" required
          defaultValue={current?.learningObjectives.join("\n")} /></label>
        <label>Domain<input name="domain" required maxLength={80} defaultValue={current?.domain} /></label>
        <label>Difficulty<select name="difficulty" defaultValue={current?.difficulty}>
          {["EASY", "MEDIUM", "HARD"].map(level => <option key={level}>{level}</option>)}
        </select></label>
        <div className={styles.actions}>
          <label>Duration (minutes)<input type="number" required name="durationMinutes"
            min={1} max={1440} defaultValue={current?.durationMinutes ?? 15} /></label>
          <label>Participant capacity<input type="number" required name="capacity"
            min={1} max={500} defaultValue={current?.capacity ?? 12} /></label>
        </div>
        <label>Fictional environment<textarea name="environment" required maxLength={5000}
          defaultValue={current?.environment} /></label>
        <label>Information sources (one per line)<textarea name="informationSources" required
          defaultValue={current?.informationSources.join("\n")} /></label>
        {canEdit && <button className="primary-button">{current ? "Save draft" : "Create draft"}</button>}
      </fieldset>
    </form>
  </>;
}
