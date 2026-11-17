import { formatAmount } from "@/estimates/numbers";

/**
 * Suite donnée à un envoi, dans l'ordre du parcours commercial (saisie à la main sur la page « Suivi »). Un devis envoyé n'est
 * ni une alerte ni « à vérifier » : neutre ; une affaire perdue sort du dossier : jaune biffé (toujours cerclé d'encre).
 */
export const OUTCOMES = [
  { code: "en_attente", label: "En attente", className: "bg-surface-2 text-muted" },
  { code: "reponse", label: "Réponse reçue", className: "bg-accent-soft text-accent" },
  { code: "visite", label: "Visite", className: "bg-accent-soft text-accent" },
  { code: "devis", label: "Devis envoyé", className: "bg-surface-2 text-fg-2" },
  { code: "gagne", label: "Gagné", className: "bg-success-soft text-success" },
  { code: "perdu", label: "Perdu", className: "bg-sorti text-on-sorti ring-1 ring-inset ring-on-sorti" },
] as const;

export type OutcomeCode = (typeof OUTCOMES)[number]["code"];

export const OUTCOME_CODES: readonly string[] = OUTCOMES.map((o) => o.code);

/** Affaires terminées : plus d'action à prévoir. */
export const CLOSED_OUTCOMES: readonly string[] = ["gagne", "perdu"];

/** Résultats pour lesquels un montant a un sens (devis, affaire gagnée ou perdue). */
export const OUTCOMES_WITH_AMOUNT: readonly string[] = ["devis", "gagne", "perdu"];

export type OutcomeState = { error?: string; message?: string } | null;

const REPLIED: readonly string[] = ["reponse", "visite", "devis", "gagne"];
const QUOTED: readonly string[] = ["devis", "gagne"];

/**
 * Jalons du suivi : la première réponse et le premier devis sont datés une seule fois,
 * et restent acquis si l'affaire est perdue ensuite.
 */
export function nextMilestones(
  current: { replied_at: string | null; quoted_at: string | null },
  outcome: string,
  now: string,
) {
  return {
    replied_at: current.replied_at ?? (REPLIED.includes(outcome) ? now : null),
    quoted_at: current.quoted_at ?? (QUOTED.includes(outcome) ? now : null),
  };
}

// Devis sur plans : le devis part de chez nous, « Devis envoyé » ne veut donc pas dire que le client a répondu.
const QUOTE_REPLIED: readonly string[] = ["reponse", "visite", "gagne"];

/** Jalons du suivi d'un devis sur plans, comme nextMilestones mais sans compter l'étape « devis » comme une réponse. */
export function nextQuoteMilestones(
  current: { replied_at: string | null; quoted_at: string | null },
  outcome: string,
  now: string,
) {
  return {
    replied_at: current.replied_at ?? (QUOTE_REPLIED.includes(outcome) ? now : null),
    quoted_at: current.quoted_at ?? (QUOTED.includes(outcome) ? now : null),
  };
}

/**
 * Montant saisi en CHF : « 12'500.50 », « 12 500,50 », « CHF 12500 » ou « 12'500.– ».
 * Vide : null. Illisible ou négatif : NaN.
 */
export function parseChf(value: string | null | undefined): number | null {
  let text = (value ?? "").trim();
  if (!text) return null;
  text = text
    .replace(/^(chf|fr\.)\s*/i, "")
    .replace(/\s*chf$/i, "")
    .replace(/[\s'’]/g, "")
    .replace(/[.,][-–—]$/, "");
  // Avec virgule et point, le dernier des deux sépare les centimes.
  const decimal = Math.max(text.lastIndexOf("."), text.lastIndexOf(","));
  if (decimal >= 0) text = `${text.slice(0, decimal).replace(/[.,]/g, "")}.${text.slice(decimal + 1)}`;
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
}

/**
 * Seul formateur des montants : « CHF 17'915.50 », toujours avec ses deux décimales, entier compris (« CHF 1'970.00 » à côté
 * de « CHF 648.60 » dans une liste : une seule écriture) ; « CHF 17'916 » seulement arrondi au franc (round : chiffres du
 * mois, statistiques). Même écriture suisse au serveur et au navigateur (formatAmount, sans Intl).
 */
export function formatChf(value: number, { round = false }: { round?: boolean } = {}) {
  return round ? `CHF ${formatAmount(Math.round(value)).replace(/\.00$/, "")}` : `CHF ${formatAmount(value)}`;
}

/** La même borne que le devis (MAX_AMOUNT : 10 000 000 CHF) pour un montant noté (signé, gagnée, perdue). */
export const MONTANT_MAX = 10_000_000;

/**
 * Un montant saisi (CHF HT, facultatif) : vide, null ; sinon un nombre entier ou à deux décimales, de 0 à 10 000 000. Chaque
 * refus est dit en clair (jamais un montant perdu sans un mot : « 1e23 » ou 400 chiffres ne passent plus).
 */
export function lireMontantChf(texte: string | null | undefined, exemple = "24'500"): { montant: number | null } | { error: string } {
  const brut = (texte ?? "").trim();
  const m = parseChf(brut);
  if (m === null) return { montant: null };
  if (Number.isNaN(m) || m < 0) return { error: `Montant illisible : indiquez un nombre en CHF, par exemple ${exemple}.` };
  if (!Number.isFinite(m) || m > MONTANT_MAX) return { error: "Montant trop élevé : 10'000'000 CHF au plus." };
  if (Math.round(m * 100) / 100 !== m) return { error: `Montant : deux décimales au plus (par exemple ${exemple}.50).` };
  return { montant: m };
}
