"use client";

import { startFollowUps } from "../jobs-actions";
import { useJob } from "../use-job";

export function FollowUpsButton() {
  const { run, running, message, error } = useJob();

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={() => run(startFollowUps)}
        disabled={running}
        className="rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2 disabled:opacity-60"
      >
        {running ? "Préparation des relances…" : "Préparer les relances"}
      </button>
      {running && <span className="text-sm text-muted">En arrière-plan : une à deux minutes.</span>}
      {!running && message && <span role="status" className="text-sm text-success">{message}</span>}
      {!running && error && <span role="alert" className="text-sm text-danger">{error}</span>}
    </div>
  );
}
