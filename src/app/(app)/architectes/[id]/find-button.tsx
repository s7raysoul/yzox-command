"use client";

import { startArchitectSearch } from "../../jobs-actions";
import { useJob } from "../../use-job";

/** Recherche web de l'e-mail officiel de ce bureau (tâche de fond, environ 30 secondes). */
export function FindButton({ architectId, hasEmail }: { architectId: string; hasEmail: boolean }) {
  const { run, running, message, error } = useJob();

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => run(() => startArchitectSearch(architectId))}
        disabled={running}
        className="rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2 disabled:opacity-60"
      >
        {running ? "Recherche sur le web…" : hasEmail ? "Chercher à nouveau" : "Chercher l'e-mail"}
      </button>
      {running && <p className="text-sm text-muted">Environ 30 secondes.</p>}
      {!running && message && (
        <p role="status" className="text-sm text-success">
          {message}
        </p>
      )}
      {!running && error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
