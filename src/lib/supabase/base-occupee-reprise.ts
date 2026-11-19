// Tâches de fond : une seconde chance quand la base est occupée (YZ503, base-occupee.ts). Côté serveur seulement (Node).
// Aucun import de next/… : chargé par les tâches de fond de Netlify (src/jobs/fonctions-sans-next.test.ts).
//
// Une tâche de fond (le contrôle des notes, l'alerte de fin de collecte…) n'a personne pour toucher « Réessayer » : une
// lecture refusée par la file commune y est relancée une fois, après une courte pause. postgrest-js ne relance jamais un
// appel de fonction (POST) : c'est fait ici, au niveau du fetch du client à clé de service (admin.ts), pour tous les appels
// de la tâche, en dehors de la file du processus (la seconde chance reprend son tour). Ailleurs (un écran), rien n'est
// relancé : l'écran le dit, et la personne réessaie.

import { AsyncLocalStorage } from "node:async_hooks";
import { CODE_BASE_OCCUPEE } from "./base-occupee";

/** La pause avant la seconde chance d'une tâche de fond. */
export const PAUSE_AVANT_REPRISE_MS = 1_500;

const CLE_TACHE = Symbol.for("base-occupee.tache-de-fond");

/** Le drapeau « tâche de fond », le même partout dans un processus (le module peut être chargé plusieurs fois). */
function drapeau(): AsyncLocalStorage<true> {
  const monde = globalThis as { [CLE_TACHE]?: AsyncLocalStorage<true> };
  return (monde[CLE_TACHE] ??= new AsyncLocalStorage<true>());
}

/** Ce que `f` lance (et tout ce qu'elle appelle) est une tâche de fond : une lecture refusée par la file y a une seconde chance. */
export function enTacheDeFond<T>(f: () => T): T {
  return drapeau().run(true, f);
}

/** Le code en cours tourne-t-il dans une tâche de fond (enTacheDeFond) ? */
export function estEnTacheDeFond(): boolean {
  return drapeau().getStore() === true;
}

type Fetch = typeof fetch;

/** La réponse est-elle le refus de la file commune (HTTP 503, code YZ503) ? Lue sur une copie : la réponse reste entière. */
export async function reponseBaseOccupee(reponse: Response): Promise<boolean> {
  if (reponse.status !== 503) return false;
  try {
    const corps: unknown = await reponse.clone().json();
    return corps !== null && typeof corps === "object" && (corps as { code?: unknown }).code === CODE_BASE_OCCUPEE;
  } catch {
    return false;
  }
}

/**
 * Un fetch qui, dans une tâche de fond seulement, relance une fois un appel de fonction refusé par la file commune (YZ503),
 * après `pauseMs`. Jamais PGRST002 (503 aussi) ni 57014 ni rien d'autre ; jamais un appel annulé ; jamais plus d'une fois.
 * La seconde réponse est rendue telle quelle (refusée de nouveau : l'appelant voit YZ503 et dit « impossible » comme
 * aujourd'hui). Sans la file commune en base, YZ503 n'arrive jamais : rien ne change.
 */
export function fetchAvecUneReprise(
  base: Fetch,
  {
    pauseMs = PAUSE_AVANT_REPRISE_MS,
    actif = estEnTacheDeFond,
    attendre = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  }: { pauseMs?: number; actif?: () => boolean; attendre?: (ms: number) => Promise<void> } = {},
): Fetch {
  return async (input, init) => {
    const reponse = await base(input, init);
    const adresse = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!adresse.includes("/rest/v1/rpc/") || !actif() || init?.signal?.aborted) return reponse;
    if (!(await reponseBaseOccupee(reponse))) return reponse;
    console.warn("Base occupée : la lecture est relancée une fois", { fonction: /\/rest\/v1\/rpc\/([A-Za-z0-9_]+)/.exec(adresse)?.[1] ?? null });
    await attendre(pauseMs);
    if (init?.signal?.aborted) return reponse;
    return base(input, init);
  };
}
