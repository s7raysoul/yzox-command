// Le suivi, par la fiche, d'une recherche des coordonnées qui tourne (module pur : le navigateur s'en sert, suivi.test.ts le
// vérifie). Le serveur de production est petit : les interrogations s'espacent, et le suivi s'arrête toujours.

/**
 * Le temps au-delà duquel le suivi abandonne : la durée maximale d'une recherche (DUREE_MAX_RECHERCHE_MS, 6 minutes, de la
 * réservation au solde, src/architects/coordonnees.ts) plus le temps qu'une tâche en file soit prise, plus une marge.
 * suivi.test.ts vérifie qu'il reste au-dessus de cette durée.
 */
export const SUIVI_MAX_MS = 9 * 60_000;

/** Réponses vides ou en erreur de suite (réseau, session expirée, tâche introuvable) avant d'abandonner. */
export const SUIVI_RATES_MAX = 3;

/** Une tâche « en file » ne compte comme une recherche qui tourne que si elle a moins de deux minutes (sinon : jamais partie). */
export const EN_FILE_RECENTE_MS = 2 * 60_000;

/** Le délai avant la n-ième interrogation (n à partir de 0) : 3 s au début, puis 5 s, puis 10 s, puis 20 s. */
export function delaiDuSuivi(n: number): number {
  if (n < 4) return 3_000;
  if (n < 10) return 5_000;
  if (n < 22) return 10_000;
  return 20_000;
}

/** Après une réponse : continuer, ou s'arrêter (et pourquoi). */
export function suiteDuSuivi(
  { depuisMs, ratesDeSuite }: { depuisMs: number; ratesDeSuite: number },
): "continuer" | "ne-repond-pas" {
  if (depuisMs >= SUIVI_MAX_MS) return "ne-repond-pas";
  if (ratesDeSuite >= SUIVI_RATES_MAX) return "ne-repond-pas";
  return "continuer";
}

export const PHRASE_EN_COURS = "Recherche de son e-mail et de son téléphone en cours (quelques minutes au plus). La fiche se met à jour toute seule.";
export const PHRASE_NE_REPOND_PAS = "La recherche ne répond pas : réessayez.";
