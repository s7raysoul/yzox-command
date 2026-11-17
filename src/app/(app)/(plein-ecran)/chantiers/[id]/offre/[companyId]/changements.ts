import { piecesChangees, type Piece } from "@/offers/pieces";

// Ce que « Corriger le texte » de l'offre envoie à l'enregistrement (lot 8, point 3), module pur : seulement ce qui a changé —
// les textes corrigés, la liste des pièces gardées si elle a changé (une pièce retirée, remise, ajoutée), l'adresse de
// l'adjudicateur si elle a changé (elle devient alors « corrigée à la main »). Rien de changé : un objet vide (rien ne part).

export type PieceVue = { p: Piece; retiree: boolean };

export function changementsDeLOffre({
  avant,
  valeurs,
  piecesAvant,
  pieces,
  adresseAvant,
  adresse,
}: {
  avant: Readonly<Record<string, string>>;
  valeurs: Readonly<Record<string, string>>;
  piecesAvant: readonly Piece[];
  pieces: readonly PieceVue[];
  adresseAvant: string;
  adresse: string;
}): Record<string, string> {
  const changes: Record<string, string> = Object.fromEntries(Object.entries(valeurs).filter(([cle, v]) => v.trim() !== (avant[cle] ?? "").trim()));
  const gardees = pieces.filter((x) => !x.retiree).map((x) => x.p);
  if (piecesChangees(piecesAvant, gardees)) changes.documents_checklist = JSON.stringify(gardees);
  if (adresse.trim() !== adresseAvant.trim()) changes.recipient_email = adresse.trim();
  return changes;
}

/** « Retirer » / « Remettre » une pièce avant d'enregistrer : la liste avec ce seul changement. */
export function basculerPiece(pieces: readonly PieceVue[], i: number): PieceVue[] {
  return pieces.map((x, j) => (j === i ? { ...x, retiree: !x.retiree } : x));
}
