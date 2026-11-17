import { lienDuDevis } from "@/quotes/lien-du-devis";

// Un enregistrement du devis qui échoue en quittant sa page (la page n'est plus là pour le dire) : un mot gardé dans la
// session du navigateur, dit à la page suivante, avec un lien pour y revenir. Module pur (le stockage est passé), testé.

export const CLE_PERTE = "devis:pas-enregistre";

type Stockage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Garde le mot ; un stockage absent ou plein (navigation privée) ne casse rien. */
export function noterLaPerte(stockage: Stockage | null | undefined, devis: { id: string; numero: string }) {
  try {
    stockage?.setItem(CLE_PERTE, JSON.stringify({ id: devis.id, numero: devis.numero }));
  } catch {
    // Rien à faire : sans stockage, on ne peut pas le dire plus tard.
  }
}

/** Le message à dire une fois (le mot est retiré), et le lien pour revenir au devis ; null s'il n'y a rien. */
export function lireLaPerte(stockage: Stockage | null | undefined): { texte: string; voir: string } | null {
  try {
    const brut = stockage?.getItem(CLE_PERTE);
    if (!brut) return null;
    stockage?.removeItem(CLE_PERTE);
    const { id, numero } = JSON.parse(brut) as { id?: unknown; numero?: unknown };
    if (typeof id !== "string" || typeof numero !== "string") return null;
    return { texte: `Le dernier changement du devis n° ${numero} n'a pas pu être enregistré.`, voir: lienDuDevis(id) };
  } catch {
    return null;
  }
}
