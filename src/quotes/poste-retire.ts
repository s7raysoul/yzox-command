import { decryptSecret, encryptSecret } from "@/lib/crypto";
import type { QuotePosition } from "./positions";

// « Poste retiré du devis » puis « Annuler » : le poste revient tel qu'il était (même place, même article de la
// bibliothèque, même marque « lu par l'IA », même question), jamais recréé comme un poste neuf. Le retrait rend un jeton
// chiffré et authentifié par la clé du serveur (ENCRYPTION_KEY) : l'écran le renvoie tel quel, sans pouvoir rien y changer.
// La bibliothèque de prix n'est jamais écrite : seul le devis l'est.

type Retrait = { quoteId: string; version: number; rang: number; poste: QuotePosition };

/** Le jeton du poste retiré : le devis, la version écrite par le retrait, la place et le poste lui-même. */
export function jetonDuPosteRetire(r: Retrait): string {
  return encryptSecret(JSON.stringify({ q: r.quoteId, v: r.version, r: r.rang, p: r.poste }));
}

/** Le retrait relu, seulement pour ce devis et un jeton intact ; null sinon (jeton changé, autre devis, illisible). */
export function lireJetonDuPosteRetire(jeton: unknown, quoteId: string): Omit<Retrait, "quoteId"> | null {
  if (typeof jeton !== "string" || jeton.length > 20_000) return null;
  try {
    const lu = JSON.parse(decryptSecret(jeton)) as { q?: unknown; v?: unknown; r?: unknown; p?: unknown };
    if (lu.q !== quoteId || !Number.isInteger(lu.v) || !Number.isInteger(lu.r) || (lu.r as number) < 0) return null;
    const p = lu.p as QuotePosition | null;
    if (!p || typeof p !== "object" || typeof p.designation !== "string") return null;
    return { version: lu.v as number, rang: lu.r as number, poste: p };
  } catch {
    return null;
  }
}

/** Les postes avec le poste remis à sa place (à la fin si la liste a raccourci depuis). */
export function avecLePosteRemis(positions: QuotePosition[], rang: number, poste: QuotePosition): QuotePosition[] {
  const i = Math.min(Math.max(0, rang), positions.length);
  return [...positions.slice(0, i), poste, ...positions.slice(i)];
}
