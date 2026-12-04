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
export function suiteDuSuivi({
  depuisMs,
  ratesDeSuite,
  enFile = false,
}: {
  /** Depuis la création de la tâche (pas depuis le chargement de la page). */
  depuisMs: number;
  ratesDeSuite: number;
  /** La tâche est encore « en file » (pas commencée). */
  enFile?: boolean;
}): "continuer" | "ne-repond-pas" {
  if (depuisMs >= SUIVI_MAX_MS) return "ne-repond-pas";
  if (ratesDeSuite >= SUIVI_RATES_MAX) return "ne-repond-pas";
  // Encore en file après deux minutes : son déclenchement a échoué, elle ne partira pas.
  if (enFile && depuisMs >= EN_FILE_RECENTE_MS) return "ne-repond-pas";
  return "continuer";
}

export const PHRASE_EN_COURS = "Recherche de son e-mail et de son téléphone en cours (quelques minutes au plus). La fiche se met à jour toute seule.";
export const PHRASE_NE_REPOND_PAS = "La recherche ne répond pas : réessayez.";

export type EtatDeTache = { status: "queued" | "running" | "done" | "error"; message?: string; error?: string } | null;
export type FinDuSuivi = { fin: "fini"; message?: string } | { fin: "erreur"; erreur: string } | { fin: "ne-repond-pas" } | { fin: "arrete" };

/**
 * La boucle du suivi (la fiche, recherche-en-cours.tsx) : interroge la tâche de plus en plus espacé et s'arrête toujours.
 * `debut` : la création de la tâche (ms). `lire` rend null quand la réponse manque (réseau, session) ; « Tâche introuvable »
 * compte aussi comme une réponse ratée. `arrete` : la page a été quittée.
 */
export async function suivreLaTache({
  lire,
  attendre,
  maintenant = Date.now,
  debut,
  arrete = () => false,
}: {
  lire: () => Promise<EtatDeTache>;
  attendre: (ms: number) => Promise<void>;
  maintenant?: () => number;
  debut: number;
  arrete?: () => boolean;
}): Promise<FinDuSuivi> {
  let rates = 0;
  for (let n = 0; ; n++) {
    await attendre(delaiDuSuivi(n));
    if (arrete()) return { fin: "arrete" };
    const s = await lire().catch(() => null);
    if (arrete()) return { fin: "arrete" };
    if (s?.status === "done") return { fin: "fini", message: s.message };
    const introuvable = s?.status === "error" && s.error === "Tâche introuvable.";
    if (s?.status === "error" && !introuvable) return { fin: "erreur", erreur: s.error ?? "La recherche a échoué." };
    rates = !s || introuvable ? rates + 1 : 0;
    if (suiteDuSuivi({ depuisMs: maintenant() - debut, ratesDeSuite: rates, enFile: s?.status === "queued" }) === "ne-repond-pas") return { fin: "ne-repond-pas" };
  }
}
