// Contrôle simple d'une adresse e-mail saisie (destinataire, adresse d'envoi).
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(value: string | null | undefined): value is string {
  return typeof value === "string" && EMAIL_RE.test(value);
}

// Identifiant (uuid) reçu du navigateur.
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Date AAAA-MM-JJ qui existe vraiment (pas de 31 février). */
export function isIsoDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}
