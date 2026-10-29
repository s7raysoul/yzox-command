"use client";

import { startArchitects } from "../jobs-actions";
import { useJob } from "../use-job";

/** Recherche des e-mails qui manquent aux prises de contact à valider (même tâche que celle du matin). */
export function SearchButton() {
  const { run, running, message, error } = useJob();

  return (
    <div className="flex max-w-full flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={() => run(startArchitects)}
        disabled={running}
        className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
      >
        {running ? "Recherche en cours…" : "Chercher les e-mails manquants"}
      </button>
      {running && <span className="text-sm text-muted">En arrière-plan : quelques minutes.</span>}
      {!running && message && <span role="status" className="text-sm text-success">{message}</span>}
      {!running && error && <span role="alert" className="text-sm text-danger">{error}</span>}
    </div>
  );
}
