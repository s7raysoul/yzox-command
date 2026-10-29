// Contrôle simple d'une adresse e-mail saisie (destinataire, adresse d'envoi).
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(value: string | null | undefined): value is string {
  return typeof value === "string" && EMAIL_RE.test(value);
}
