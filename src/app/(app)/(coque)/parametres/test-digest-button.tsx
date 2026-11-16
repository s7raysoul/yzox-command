"use client";

import { Send } from "lucide-react";
import { BoutonTache } from "@/app/(app)/_outils/bouton-tache";
import { startDigestTest } from "../jobs-actions";

/** Envoi d'un récapitulatif de test (tâche de fond, administrateurs) : bouton secondaire, résultat affiché dessous. */
export function TestDigestButton() {
  return <BoutonTache start={startDigestTest} label="Envoyer un test" enCoursLabel="Envoi du test…" aide="En arrière-plan : quelques secondes." icone={<Send aria-hidden />} />;
}
