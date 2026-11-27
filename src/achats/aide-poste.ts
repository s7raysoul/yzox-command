import type { ArticleVu, LienVu, PosteAvecLien } from "./poste-materiel";
import {
  calculer,
  coteDistinctive,
  memeOuvrage,
  materielDuLien,
  quantiteDite,
  ressemblance,
  uniteCanonique,
  bornesDuPrix,
  uniteDite,
  unitesEgales,
  voisinChoisi,
  voisins,
  type Materiel,
  type PosteBiblio,
  type Proposition,
  type Voisin,
} from "./poste-sans-prix";
import { prixEnClair, type CleArticle } from "./prix-achat";

// « Proposer un prix » devant un poste de devis sans prix (lot « poste-materiel », écrans) : la partie pure qui choisit le
// poste voisin dans la bibliothèque de l'entreprise, dit où en est son matériel (le lien confirmé par le patron), décide de la
// quantité de matériel du poste, et fait le calcul quand tout est là (calculer de poste-sans-prix.ts, ses garde-fous intacts).
// Aucune lecture ici : l'action serveur lit la bibliothèque et les prix payés, puis appelle ces fonctions.

/** Un poste de la bibliothèque tel que l'écran le montre (la feuille « Choisir le poste voisin », la tête du calcul). */
export type PosteVoisinVu = {
  id: string;
  designation: string;
  unite: string | null;
  prix: number;
  /** Trouvé par la règle stricte des voisins (même ouvrage, même unité, mots proches) : il peut être choisi tout seul. */
  proche: boolean;
  /** Ce qui le distingue, sous sa désignation coupée (« Épaisseur 140 mm (ce poste : 60 mm) ») ; null si rien de sûr n'est lu. */
  cote: string | null;
  /** Du même ouvrage (même matière principale, pas un contre-lattage pour un lattage) : seul un tel poste se propose d'un appui. */
  memeOuvrage: boolean;
  lien:{ etat: LienVu["etat"]; designation: string | null; complement: string | null; quantite: number; unite: string | null } | null;
};

/** D'où vient la quantité de matériel du poste : du patron, du voisin (même sorte de matériel), de la désignation, ou 1 par défaut. */
export type OrigineQuantite = "vous" | "voisin" | "designation" | "defaut";

/** La quantité de matériel du poste telle que l'écran l'envoie : choisie par le patron, ou trouvée par les règles (ou rien). */
export type QuantiteDemandee = { nombre: number | null; origine: "vous" | "regles" };

/** Où en est le calcul pour le voisin choisi. */
export type EtatProposition =
  | { sorte: "sans_voisin" }
  /** Le voisin n'a pas de matériel retenu : la question, une seule fois. */
  | { sorte: "a_relier"; voisin: string }
  /** Le voisin a changé de désignation ou d'unité depuis le lien : le lien ne compte plus tant qu'il n'est pas reconfirmé. */
  | { sorte: "a_confirmer"; voisin: string; lien: LienVu }
  /** Le matériel du voisin n'a plus de prix payé (document retiré, ou seulement des offres) : pas de calcul. */
  | { sorte: "sans_prix"; voisin: string; lien: LienVu }
  /** La quantité du poste ne se devine pas (l'article ne se compte pas dans l'unité du poste) : on la demande. */
  | { sorte: "quantite_a_dire"; voisin: string }
  | { sorte: "calcul"; voisin: string; proposition: Proposition; quantite: number; origine: OrigineQuantite };

/** Les postes d'une entreprise avec un prix et la même unité que le poste : les seuls qui peuvent servir de voisin. */
export function memeUnite(poste: { unit: string | null }, bibliotheque: readonly PosteAvecLien[]): PosteAvecLien[] {
  const u = uniteCanonique(poste.unit);
  if (!u) return [];
  return bibliotheque.filter((p) => p.prix != null && p.prix > 0 && uniteCanonique(p.unite) === u);
}

const enBiblio = (p: PosteAvecLien): PosteBiblio => ({ id: p.id, designation: p.designation, unit: p.unite, unit_price: p.prix });

/**
 * Le voisin du calcul : celui que le patron a choisi (voisinId, un poste de même unité de la bibliothèque), sinon le plus
 * proche selon voisins() (strict : jamais relâché pour choisir tout seul). Rend aussi la liste à montrer : les voisins de la
 * règle stricte d'abord, puis tous les autres postes de même unité, rangés par ressemblance (matière, épaisseur, mots) ; à
 * ressemblance égale, ceux dont le matériel est déjà retenu d'abord.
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
    cote: coteDistinctive(poste, p),
    memeOuvrage: memeOuvrage(poste, p),
    lien: p.lien ? { etat: p.lien.etat, designation: p.lien.article.designation, complement: p.lien.article.complement, quantite: p.lien.quantite, unite: p.lien.article.unite } : null,
  });
  const idsProches = new Set(proches.map((v) => v.poste.id));
  const retenu = (p: PosteAvecLien) => (p.lien?.etat === "lie" ? 1 : 0);
  const autres = candidats
    .filter((p) => !idsProches.has(p.id))
    .map((p) => ({ p, s: Number(ressemblance(poste, p).toFixed(3)) }))
    .sort((x, y) => y.s - x.s || retenu(y.p) - retenu(x.p) || x.p.designation.localeCompare(y.p.designation, "fr"))
    .map((x) => vu(x.p, false));
  const liste = [...proches.map((v) => vu(parId.get(v.poste.id)!, true)), ...autres];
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
 * La quantité de matériel du poste, par unité du poste :
 *   1. celle que le patron a dite ;
 *   2. celle du voisin, seulement si son article se compte dans la même unité que celui du poste (même sorte de matériel) ET
 *      si la désignation du poste ne la contredit pas : elle dit la même quantité que celle du voisin, ou elle n'en dit rien
 *      (quantiteDite). Une désignation courte (« Cloison Fermacell 15 mm ») reprend donc la quantité de son voisin, que
 *      celui-ci la dise ou non ; reprise alors que la désignation du poste ne dit rien : « reprise du voisin », à vérifier ;
 *   3. sinon ce que dit la désignation du poste (règles) : « 2 plaques par face » d'une cloison vaut 4, même si le voisin
 *      (« 1 plaque par face ») en compte 2 ;
 *   4. sinon 1 quand l'article se compte dans l'unité du poste ; sinon rien : on la demande, on ne la devine pas.
 */
export function quantiteDuPoste(d: {
  demandee: QuantiteDemandee;
  uniteArticle: string | null;
  unitePoste: string | null;
  /** Ce que la désignation du poste dit de sa quantité (quantiteDite), null si elle n'en dit rien. */
  ditePoste?: number | null;
  voisin: { quantite: number; uniteArticle: string | null; dite?: number | null } | null;
}): { nombre: number; origine: OrigineQuantite } | null {
  const { demandee, uniteArticle, unitePoste, voisin } = d;
  const ditePoste = d.ditePoste ?? null;
  if (demandee.origine === "vous" && demandee.nombre != null) return { nombre: demandee.nombre, origine: "vous" };
  if (voisin && unitesEgales(voisin.uniteArticle, uniteArticle) && (ditePoste === null || ditePoste === (voisin.dite ?? null))) return { nombre: voisin.quantite, origine: "voisin" };
  if (demandee.nombre == null && ditePoste != null && unitesEgales(uniteArticle, unitePoste)) return { nombre: ditePoste, origine: "designation" };
  if (demandee.nombre != null && unitesEgales(uniteArticle, unitePoste)) return { nombre: demandee.nombre, origine: demandee.nombre !== 1 ? "designation" : "defaut" };
  if (demandee.nombre != null) return { nombre: demandee.nombre, origine: "designation" };
  if (unitesEgales(uniteArticle, unitePoste)) return { nombre: 1, origine: "defaut" };
  return null;
}

/**
 * Où en est le calcul, et le calcul lui-même quand tout est là : le voisin choisi, son lien « lie » avec un prix payé, le
 * matériel du poste et sa quantité. prixPayes : les articles lus (poste_materiel_prix_payes), avec leurs lignes.
 */
export function etatDuCalcul(d: {
  poste: { designation: string; unit: string | null };
  choisi: { poste: PosteAvecLien; voisin: Voisin } | null;
  nouveau: { article: ArticleVu; quantite: QuantiteDemandee };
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
  const ditePoste = quantiteDite(poste.designation);
  const q = quantiteDuPoste({
    demandee: nouveau.quantite,
    uniteArticle: nouveau.article.unite,
    unitePoste: poste.unit,
    ditePoste,
    voisin: { quantite: l.quantite, uniteArticle: ancienArticle.unite, dite: quantiteDite(choisi.poste.designation) },
  });
  if (!q) return { sorte: "quantite_a_dire", voisin: id };
  const ancien: Materiel = materielDuLien(ancienArticle, l.quantite);
  const n: Materiel = materielDuLien(nouveau.article, q.nombre);
  // Reprise du voisin alors que la désignation de ce poste ne dit rien de sa quantité, ET différente de ce que l'écran aurait
  // pris sans voisin (1 dans la même unité, ou ce que disent les règles) : « À vérifier », mais sous les raisons qui touchent le
  // prix lui-même (rabais 9, part du matériel 6, dates 5). La même valeur que sans voisin : rien à redire.
  const sansVoisin = quantiteDuPoste({ demandee: nouveau.quantite, uniteArticle: nouveau.article.unite, unitePoste: poste.unit, ditePoste, voisin: null });
  const reprise = q.origine === "voisin" && ditePoste === null && (sansVoisin === null || Math.abs(sansVoisin.nombre - q.nombre) > 1e-9);
  const enPlus = reprise ? [{ poids: POIDS_QUANTITE_REPRISE, texte: `Quantité reprise de votre poste voisin (${nombreDit(q.nombre)} par unité) : la désignation de ce poste n'en dit rien, vérifiez-la.` }] : [];
  return { sorte: "calcul", voisin: id, proposition: calculer({ poste, voisin: choisi.voisin, ancien, nouveau: n, aujourdhui, enPlus }), quantite: q.nombre, origine: q.origine };
}

/**
 * Ce que coûte le matériel par unité du poste (la ligne « Pour ce poste »), quand la quantité n'est pas 1, que les unités
 * diffèrent, ou que le calcul prend un autre prix que le dernier payé. Elle ne dit jamais un autre prix que celui du calcul
 * sans le dire :
 *   - payé à des prix qui varient (les deux bornes) : les deux coûts, « 4 m² × de 13.49 à 20.75 = de 53.96 à 83.00 CHF par m² » ;
 *   - sinon, si le calcul prend un autre prix que le dernier : « 4 m² × 13.49 = 53.96 CHF par m² (le prix du calcul ; dernier
 *     prix payé : 14.10) » ;
 *   - sinon le dernier prix : « 2.9 mètres × 0.935 = 2.71 CHF par m² ».
 * null quand il n'y a rien à dire de plus que le prix de l'article.
 */
export function coutParUnite(
  a: Pick<ArticleVu, "dernier_prix" | "prix_min" | "prix_max" | "unite" | "monnaie">,
  quantite: number,
  unitePoste: string | null,
  prixDuCalcul: number | null = null,
): string | null {
  const autrePrix = prixDuCalcul !== null && Math.abs(prixDuCalcul - a.dernier_prix) > 1e-9;
  const bornes = bornesDuPrix(a);
  if (quantite === 1 && unitesEgales(a.unite, unitePoste) && !autrePrix && !(bornes && prixDuCalcul !== null)) return null;
  const q = `${nombreDit(quantite)} ${uniteDite(a.unite, quantite >= 2)}`;
  const par = `${a.monnaie} par ${uniteDite(unitePoste)}`;
  if (bornes) return `${q} × de ${prixEnClair(bornes[0])} à ${prixEnClair(bornes[1])} = de ${prixEnClair(quantite * bornes[0])} à ${prixEnClair(quantite * bornes[1])} ${par}`;
  if (autrePrix) return `${q} × ${prixEnClair(prixDuCalcul!)} = ${prixEnClair(quantite * prixDuCalcul!)} ${par} (le prix du calcul ; dernier prix payé : ${prixEnClair(a.dernier_prix)})`;
  return `${q} × ${prixEnClair(a.dernier_prix)} = ${prixEnClair(quantite * a.dernier_prix)} ${par}`;
}

/** Une quantité par unité tapée :un nombre de plus de 0 à 1000, 6 décimales au plus (la règle de la base) ; null sinon. */
export function quantiteValable(texte: string): number | null {
  const t = texte.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,6})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n <= 1000 ? n : null;
}

const nombreDit = (q: number) => String(Number(q.toFixed(6)));

/** Le poids de « Quantité reprise de votre poste voisin » : sous les raisons qui touchent le prix (dates 5, part 6, rabais 9). */
export const POIDS_QUANTITE_REPRISE = 4.5;

export const sameCle =(x: CleArticle, y: CleArticle) => x.f === y.f && x.a === y.a && x.u === y.u && x.m === y.m;

/**
 * La clé d'une demande de calcul : tout ce dont le prix proposé dépend à l'écran. Un résultat ne se « prend » que si sa clé est
 * celle de la saisie d'aujourd'hui (un calcul fait pour une ancienne désignation, un autre matériel ou une autre quantité ne
 * peut jamais finir dans la case).
 */
export function cleDeCalcul(d: { companyId: string; designation: string; unite: string; k: CleArticle; quantite: QuantiteDemandee; voisinId: string | null }): string {
  return JSON.stringify([d.companyId, d.designation.trim(), d.unite.trim(), d.k.f, d.k.a, d.k.u, d.k.m, d.quantite.nombre, d.quantite.origine, d.voisinId]);
}

/**
 * « Annuler » après « Retenir » : remettre exactement l'état d'avant. Possible quand le lien était nouveau (on le retire) ou
 * remplaçait un lien qui valait (on le remet). Pas quand « Retenir » a repris un lien « à confirmer » (poste modifié) : la base
 * l'a effacé, et rien ne permet de le recréer à l'identique sans changer la base ; « Annuler » n'est alors pas proposé.
 */
export function annulationPossible(avant: { etat: string } | null): boolean {
  return avant === null || avant.etat === "lie";
}
