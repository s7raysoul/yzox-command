"use client";

import { Search } from "lucide-react";
import { JobButton } from "../../job-button";
import { startArchitectSearch } from "../../jobs-actions";

/** Recherche web de l'e-mail officiel de ce bureau (tâche de fond, environ 30 secondes). */
export function FindButton({ architectId, hasEmail }: { architectId: string; hasEmail: boolean }) {
  return (
    <JobButton
      start={() => startArchitectSearch(architectId)}
      label={hasEmail ? "Chercher à nouveau" : "Chercher l'e-mail"}
      runningLabel="Recherche sur le web…"
      hint="Environ 30 secondes."
      variant="secondary"
      icon={<Search aria-hidden />}
    />
  );
}
