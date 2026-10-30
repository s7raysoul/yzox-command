"use client";

import { MailSearch } from "lucide-react";
import { JobButton } from "../job-button";
import { startArchitects } from "../jobs-actions";

/** Recherche des e-mails qui manquent aux prises de contact à valider (même tâche que celle du matin). */
export function SearchButton() {
  return (
    <JobButton
      start={startArchitects}
      label="Chercher les e-mails manquants"
      runningLabel="Recherche en cours…"
      hint="En arrière-plan : quelques minutes."
      icon={<MailSearch aria-hidden />}
      align="end"
    />
  );
}
