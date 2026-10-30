"use client";

import { MailSearch } from "lucide-react";
import { JobButton } from "../job-button";
import { startArchitects } from "../jobs-actions";

/** Recherche des e-mails qui manquent aux prises de contact à valider (même tâche que celle du matin). */
export function SearchButton() {
  return (
    <JobButton
      start={startArchitects}
      label="Trouver les e-mails sur le web"
      runningLabel="Recherche sur le web…"
      hint="En arrière-plan : quelques minutes."
      icon={<MailSearch aria-hidden />}
      align="end"
    />
  );
}
