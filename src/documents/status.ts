// État d'un document selon sa date d'échéance, par rapport au jour en Suisse (AAAA-MM-JJ).
export const SOON_DAYS = 30;

export type DocumentStatusKind = "valide" | "bientot" | "expire" | "sans_date";
export type DocumentStatus = { kind: DocumentStatusKind; days: number | null };

/** Nombre de jours entre deux dates AAAA-MM-JJ (positif si `to` est après `from`). */
export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Date AAAA-MM-JJ décalée de quelques jours. */
export function addDays(day: string, days: number) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** valide, bientôt échu (30 jours ou moins), expiré (échéance passée) ou sans date. */
export function documentStatus(expiresOn: string | null, today: string): DocumentStatus {
  if (!expiresOn) return { kind: "sans_date", days: null };
  const days = daysBetween(today, expiresOn);
  if (days < 0) return { kind: "expire", days };
  return { kind: days <= SOON_DAYS ? "bientot" : "valide", days };
}

/** Un document encore utilisable : sans date ou échéance aujourd'hui ou plus tard. */
export function isUsable(status: DocumentStatus) {
  return status.kind !== "expire";
}

export function statusLabel({ kind, days }: DocumentStatus) {
  if (kind === "sans_date") return "Sans date";
  if (kind === "expire") return "Expiré";
  if (kind === "valide") return "Valide";
  if (days === 0) return "Expire aujourd'hui";
  if (days === 1) return "Expire demain";
  return `Expire dans ${days} jours`;
}

// À renouveler bientôt : cadre tireté « à vérifier » ; expiré : sorti du dossier, jaune biffé cerclé d'encre (pas une erreur).
export const STATUS_BADGE: Record<DocumentStatusKind, string> = {
  valide: "bg-success-soft text-success",
  bientot: "a-verifier text-fg-2",
  expire: "bg-sorti text-on-sorti ring-1 ring-inset ring-on-sorti",
  sans_date: "bg-surface-2 text-muted",
};
