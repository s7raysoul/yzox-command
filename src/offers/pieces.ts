import type { OfferContent } from "./draft";

// Les pièces à joindre d'une offre (content.documents_checklist), corrigées dans « Corriger le texte » de la page de l'offre
// (lot 8, point 3) : retirer une pièce de la liste, la remettre avant d'enregistrer, en ajouter une. Module pur : l'enregistrement
// (enregistrerBrouillon) lit le champ « documents_checklist » du formulaire (la liste entière, en JSON) ; absent, la liste ne change
// pas. Les mêmes formes que la rédaction (src/offers/draft.ts).

export type Piece = OfferContent["documents_checklist"][number];

const STATUTS: readonly Piece["status"][] = ["dans_le_profil", "a_preparer", "a_verifier"];
export const MAX_PIECES = 40;
const MAX_ITEM = 300;
const MAX_NOTE = 500;

/** La liste envoyée par le formulaire ; undefined sans champ (rien ne change) ; une erreur en mots si elle est illisible. */
export function lirePieces(valeur: FormDataEntryValue | null): { pieces: Piece[] } | { error: string } | undefined {
  if (valeur === null) return undefined;
  if (typeof valeur !== "string") return { error: "La liste des pièces est illisible : rechargez la page." };
  let brut: unknown;
  try {
    brut = JSON.parse(valeur);
  } catch {
    return { error: "La liste des pièces est illisible : rechargez la page." };
  }
  if (!Array.isArray(brut)) return { error: "La liste des pièces est illisible : rechargez la page." };
  if (brut.length > MAX_PIECES) return { error: `Pas plus de ${MAX_PIECES} pièces à joindre.` };
  const pieces: Piece[] = [];
  for (const p of brut) {
    const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
    const item = typeof o.item === "string" ? o.item.replace(/\s+/g, " ").trim() : "";
    if (!item) continue;
    if (item.length > MAX_ITEM) return { error: `Le nom d'une pièce est trop long (${MAX_ITEM} caractères au plus).` };
    const note = typeof o.note === "string" ? o.note.trim() : "";
    if (note.length > MAX_NOTE) return { error: "La note d'une pièce est trop longue." };
    const status = STATUTS.includes(o.status as Piece["status"]) ? (o.status as Piece["status"]) : "a_preparer";
    pieces.push({ item, status, note });
  }
  return { pieces };
}

/** Une pièce ajoutée à la main : à préparer, sans note. */
export function nouvellePiece(item: string): Piece | null {
  const net = item.replace(/\s+/g, " ").trim();
  return net ? { item: net, status: "a_preparer", note: "" } : null;
}

/** La liste a-t-elle changé (pièce retirée, ajoutée, ou dans un autre ordre) ? */
export function piecesChangees(avant: readonly Piece[], apres: readonly Piece[]): boolean {
  return JSON.stringify(avant.map((p) => [p.item, p.status, p.note])) !== JSON.stringify(apres.map((p) => [p.item, p.status, p.note]));
}
