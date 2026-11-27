import type { ArticleVu, LienVu, PosteAvecLien } from "./poste-materiel";
import { calculer, materielDuLien, uniteCanonique, voisinChoisi, voisins, type Materiel, type PosteBiblio, type Proposition, type Voisin } from "./poste-sans-prix";
import type { CleArticle } from "./prix-achat";

// « Proposer un prix » devant un poste de devis sans prix (lot « poste-materiel », écrans) : la partie pure qui choisit le
// poste voisin dans la bibliothèque de l'entreprise, dit où en est son matériel (le lien confirmé par le patron), et fait le
// calcul quand tout est là (calculer de poste-sans-prix.ts, ses garde-fous intacts). Aucune lecture ici : l'action serveur lit
// la bibliothèque et les prix payés, puis appelle ces fonctions.

/** Un poste de la bibliothèque tel que l'écran le montre (la feuille « Choisir le poste voisin », la tête du calcul). */
export type PosteVoisinVu = {
  id: string;
  designation: string;
  unite: string | null;
  prix: number;
  /** Trouvé par la règle des voisins (même ouvrage, même unité, mots proches) ; sinon un autre poste de même unité. */
  proche: boolean;
  lien: { etat: LienVu["etat"]; designation: string | null; complement: string | null; quantite: number } | null;
};

/** Où en est le calcul pour le voisin choisi. */
export type EtatProposition =
  | { sorte: "sans_voisin" }
  /** Le voisin n'a pas de matériel retenu : la question, une seule fois. */
  | { sorte: "a_relier"; voisin: string }
  /** Le voisin a changé de désignation ou d'unité depuis le lien : le lien ne compte plus tant qu'il n'est pas reconfirmé. */
  | { sorte: "a_confirmer"; voisin: string; lien: LienVu }
  /** Le matériel du voisin n'a plus de prix payé (document retiré, ou seulement des offres) : pas de calcul. */
  | { sorte: "sans_prix"; voisin: string; lien: LienVu }
  | { sorte: "calcul"; voisin: string; proposition: Proposition };

/** Les postes d'une entreprise avec un prix et la même unité que le poste : les seuls qui peuvent servir de voisin. */
export function memeUnite(poste: { unit: string | null }, bibliotheque: readonly PosteAvecLien[]): PosteAvecLien[] {
  const u = uniteCanonique(poste.unit);
  if (!u) return [];
  return bibliotheque.filter((p) => p.prix != null && p.prix > 0 && uniteCanonique(p.unite) === u);
}

const enBiblio = (p: PosteAvecLien): PosteBiblio => ({ id: p.id, designation: p.designation, unit: p.unite, unit_price: p.prix });

/**
 * Le voisin du calcul : celui que le patron a choisi (voisinId, un poste de même unité de la bibliothèque), sinon le plus
 * proche selon voisins(). Rend aussi la liste à montrer : les voisins proches d'abord, puis les autres postes de même unité.
 */
export function choisirVoisin(
  poste: { designation: string; unit: string | null },
  bibliotheque: readonly PosteAvecLien[],
  voisinId?: string | null,
): { liste: PosteVoisinVu[]; choisi: { poste: PosteAvecLien; voisin: Voisin } | null } {
  const candidats = memeUnite(poste, bibliotheque);
  const parId = new Map(candidats.map((p) => [p.id, p]));
  const proches = voisins(poste, candidats.map(enBiblio));
  const vu = (p: PosteAvecLien, proche: boolean): PosteVoisinVu => ({
    id: p.id,
    designation: p.designation,
    unite: p.unite,
    prix: p.prix!,
    proche,
    lien: p.lien ? { etat: p.lien.etat, designation: p.lien.article.designation, complement: p.lien.article.complement, quantite: p.lien.quantite } : null,
  });
  const idsProches = new Set(proches.map((v) => v.poste.id));
  const liste = [...proches.map((v) => vu(parId.get(v.poste.id)!, true)), ...candidats.filter((p) => !idsProches.has(p.id)).map((p) => vu(p, false))];
  const pris = voisinId ? parId.get(voisinId) : undefined;
  if (pris) return { liste, choisi: { poste: pris, voisin: proches.find((v) => v.poste.id === pris.id) ?? voisinChoisi(poste, enBiblio(pris)) } };
  const premier = proches[0];
  return { liste, choisi: premier ? { poste: parId.get(premier.poste.id)!, voisin: premier } : null };
}

/** L'article à lire pour le voisin choisi (son lien, s'il compte et a un prix payé) ; null : pas de calcul possible. */
export function articleDuVoisin(choisi: { poste: PosteAvecLien } | null): CleArticle | null {
  const l = choisi?.poste.lien;
  return l && l.etat === "lie" && l.articleEtat === "paye" ? l.k : null;
}

/**
 * Où en est le calcul, et le calcul lui-même quand tout est là : le voisin choisi, son lien « lie » avec un prix payé, le
 * matériel du poste. prixPayes : les articles lus (poste_materiel_prix_payes), avec leurs lignes.
 */
export function etatDuCalcul(d: {
  poste: { designation: string; unit: string | null };
  choisi: { poste: PosteAvecLien; voisin: Voisin } | null;
  nouveau: { article: ArticleVu; quantite: number };
  prixPayes: ReadonlyMap<string, ArticleVu>;
  aujourdhui: string;
}): EtatProposition {
  const { poste, choisi, nouveau, prixPayes, aujourdhui } = d;
  if (!choisi) return { sorte: "sans_voisin" };
  const id = choisi.poste.id;
  const l = choisi.poste.lien;
  if (!l) return { sorte: "a_relier", voisin: id };
  if (l.etat === "a_confirmer") return { sorte: "a_confirmer", voisin: id, lien: l };
  const ancienArticle = l.articleEtat === "paye" ? [...prixPayes.values()].find((a) => sameCle(a.k, l.k)) : undefined;
  if (l.etat !== "lie" || !ancienArticle) return { sorte: "sans_prix", voisin: id, lien: l };
  const ancien: Materiel = materielDuLien(ancienArticle, l.quantite);
  const n: Materiel = materielDuLien(nouveau.article, nouveau.quantite);
  return { sorte: "calcul", voisin: id, proposition: calculer({ poste, voisin: choisi.voisin, ancien, nouveau: n, aujourdhui }) };
}

/** Une quantité par unité tapée : un nombre de plus de 0 à 1000, 6 décimales au plus (la règle de la base) ; null sinon. */
export function quantiteValable(texte: string): number | null {
  const t = texte.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,6})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n <= 1000 ? n : null;
}

export const sameCle =(x: CleArticle, y: CleArticle) => x.f === y.f && x.a === y.a && x.u === y.u && x.m === y.m;
