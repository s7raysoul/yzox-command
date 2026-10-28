"use client";

import { startCollect } from "./jobs-actions";
import { useJob } from "./use-job";

export function CollectButton() {
  const { run, running, message, error } = useJob();

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={() => run(startCollect)}
        disabled={running}
        className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
      >
        {running ? "Collecte en cours…" : "Lancer la collecte"}
      </button>
      {running && <span className="text-sm text-muted">Collecte puis analyse IA, en arrière-plan : quelques minutes.</span>}
      {!running && message && (
        <span role="status" className="text-sm text-success">
          {message}
        </span>
      )}
      {!running && error && (
        <span role="alert" className="text-sm text-danger">
          {error}
        </span>
      )}
    </div>
  );
}
