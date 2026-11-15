"use client";

import { Send } from "lucide-react";
import { JobButton } from "../job-button";
import { startDigestTest } from "../jobs-actions";

/** Envoi d'un récapitulatif de test (tâche de fond) : bouton secondaire, résultat affiché dessous. */
export function TestDigestButton() {
  return (
    <JobButton
      start={startDigestTest}
      label="Envoyer un test"
      runningLabel="Envoi du test…"
      hint="En arrière-plan : quelques secondes."
      variant="secondary"
      icon={<Send aria-hidden />}
    />
  );
}
