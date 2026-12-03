import { estHoteDeLApplication, hoteDUneAdresse, variablesDesHotes, type VariablesHotes } from "@/lib/hotes";

// Adresse par laquelle une tâche de fond est lancée (src/jobs/run.ts, declencherLaTache). Module pur, sans « next/… » : il
// est chargé aussi par les fonctions de l'hébergeur (src/jobs/fonctions-sans-next.test.ts).

/** Variables lues (une liste donnée dans les tests). */
export type VariablesDesTaches = VariablesHotes & { TACHES_URL?: string };

/**
 * Début de l'adresse de la fonction d'arrière-plan, sans barre finale ; undefined hors production (aucune adresse réglée).
 * TACHES_URL passe d'abord : c'est l'adresse du site chez l'hébergeur, qui ne dépend d'aucun nom de domaine, pour que la
 * collecte du matin parte même si le domaine de l'application ne répond plus. Elle n'est retenue que si elle est en https
 * et désigne une adresse de l'application : l'appel porte le secret des tâches, qui ne doit partir nulle part ailleurs.
 * Sinon APP_URL, comme avant.
 */
export function adresseDesTaches(env: VariablesDesTaches = { ...variablesDesHotes(), APP_URL: process.env.APP_URL, TACHES_URL: process.env.TACHES_URL }): string | undefined {
  const interne = env.TACHES_URL?.trim();
  if (interne && /^https:\/\//i.test(interne)) {
    const hote = hoteDUneAdresse(interne);
    if (hote && estHoteDeLApplication(hote, env)) return `https://${hote}`;
  }
  return env.APP_URL?.trim().replace(/\/+$/, "") || undefined;
}
