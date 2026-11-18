// Ce qui s'écrit au journal du serveur (module pur) : jamais un objet d'erreur entier. L'erreur d'un envoi (nodemailer) porte
// les adresses refusées (rejected, rejectedErrors, response), celle de la base la ligne refusée (details) : seuls le message,
// adresses masquées, et le code sont gardés. src/lib/journal.test.ts garde la règle sur tout le code.

/** Toute adresse e-mail d'un texte devient « [adresse] ». */
export function masquerAdresses(texte: string): string {
  return texte.replace(/[^\s<>"'(),;:[\]]+@[^\s<>"'(),;:[\]]+/g, "[adresse]");
}

const LONGUEUR_MAX = 300;

/** Une erreur, prête pour le journal : son message (adresses masquées, coupé) et son code, rien d'autre. */
export function pourLeJournal(e: unknown): { message: string; code: string | null } {
  const brut = e && typeof e === "object" && "message" in e ? (e as { message?: unknown }).message : typeof e === "string" ? e : null;
  const classe = e instanceof Error ? e.constructor.name : e === null ? "null" : typeof e;
  const texte = typeof brut === "string" && brut.trim() ? masquerAdresses(brut.replace(/\s+/g, " ").trim()) : `(${classe} sans message)`;
  const code = e && typeof e === "object" && "code" in e ? (e as { code?: unknown }).code : null;
  return {
    message: texte.length > LONGUEUR_MAX ? `${texte.slice(0, LONGUEUR_MAX - 1)}…` : texte,
    code: typeof code === "string" || typeof code === "number" ? String(code) : null,
  };
}
