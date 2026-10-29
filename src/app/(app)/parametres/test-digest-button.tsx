"use client";

import { startDigestTest } from "../jobs-actions";
import { useJob } from "../use-job";

export function TestDigestButton() {
  const { run, running, message, error } = useJob();

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={() => run(startDigestTest)}
        disabled={running}
        className="rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2 disabled:opacity-60"
      >
        {running ? "Envoi du récapitulatif…" : "Envoyer un récapitulatif de test"}
      </button>
      {running && <span className="text-sm text-muted">En arrière-plan : quelques secondes.</span>}
      {!running && message && <span role="status" className="text-sm text-success">{message}</span>}
      {!running && error && <span role="alert" className="text-sm text-danger">{error}</span>}
    </div>
  );
}
