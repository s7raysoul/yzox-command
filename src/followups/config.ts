function positiveInt(value: string | undefined, fallback: number) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/** Jours sans réponse avant de proposer une relance (FOLLOWUP_DAYS, 10 par défaut). */
export const FOLLOWUP_DAYS = positiveInt(process.env.FOLLOWUP_DAYS, 10);

/** Devis consulté en ligne par le client depuis l'envoi, mais pas accepté : relance proposée plus tôt (4 jours). */
export const FOLLOWUP_VIEWED_DAYS = Math.min(4, FOLLOWUP_DAYS);

// Claude Haiku 5.5 par défaut : relances courtes, rédaction économique. FOLLOWUP_MODEL permet d'en choisir un autre.
export const FOLLOWUP_MODEL = process.env.FOLLOWUP_MODEL || "claude-haiku-5-5";

/** Relances rédigées au plus par passage : le reste attend le passage suivant. */
export const MAX_PER_RUN = 40;

export type FollowUpReason = "sans_reponse" | "permis_delivre";
