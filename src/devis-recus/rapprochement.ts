import type { PriceItem } from "@/estimates/library";
import { normalizeUnit } from "@/estimates/numbers";
import type { EstimatePosition } from "@/estimates/positions";
import type { QuotePosition } from "@/quotes/positions";
import type { OrigineDuPrix, PosteDuPatron, Rapprochement } from "./comparaison";
import type { ChapitreRecu, LigneRecue } from "./lecture-devis";

// Retrouver les postes du patron pour les lignes d'un devis reçu (lot « devis reçus », étape 1) : la partie pure.
//
// Le choix (11.12.2026) : deux passes.
//   1. Sans IA, gratuite : une ligne écrite comme un de ses postes (mêmes mots une fois simplifiés, même unité) lui est
//      rapprochée, « identique ». Rare entre deux entreprises, mais sûre, et le cas courant quand il compare à son propre
//      devis repris d'un autre.
//   2. Par l'IA, pour le reste : le rapprochement du chiffrage des séries de prix (src/estimates/match.ts, matchPositions),
//      tel quel. Il fait exactement ce travail (une position décrite par une autre entreprise → un article de sa
//      bibliothèque, même ouvrage, même unité, une confiance), avec la garde des unités et le prix toujours repris de la
//      bibliothèque. Claude Haiku 5.5, la bibliothèque en cache, 60 positions par appel. Seuls « haute » (et « identique »)
//      comptent tout seuls ; « moyenne » et « faible » sont montrés comme des propositions à confirmer.
// Les règles sans IA de l'aide « poste sans prix » (src/achats/poste-sans-prix.ts : voisins, ressemblance) ne conviennent
// pas pour trouver le même poste : elles cherchent un poste VOISIN (même ouvrage, autre cote), pour le calcul du prix d'un
// poste qui n'en a pas. Elles servent ensuite, dans l'éditeur, pour une ligne qu'il ajoute sans prix.
//
// Un chapitre au forfait (un total, des travaux sans quantité) ne se rapproche pas d'un seul poste : il se compare à une
// composition (ses postes et leurs quantités) qui vient de son devis pour ce chantier (compositionsParChapitre), ou de lui.

/** Les mots d'une désignation, simplifiés : sans accents, sans majuscules, sans ponctuation. */
export function motsSimples(t: string): string {
  return t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Ses postes de bibliothèque, comme le rapprochement les reçoit. */
export const postesDeLaBibliotheque = (items: readonly PriceItem[]): PosteDuPatron[] =>
  items.filter((i) => i.unit_price !== null).map((i) => ({ id: i.id, designation: i.designation, unite: i.unit, prix: Number(i.unit_price), article: i.id }));

/** Les postes chiffrés d'un de ses devis (options comprises), comme le rapprochement les reçoit. */
export function postesDuDevis(quoteId: string, positions: readonly QuotePosition[]): PosteDuPatron[] {
  return positions.flatMap((p, i) =>
    p.unit_price === null ? [] : [{ id: `devis:${quoteId}:${i}`, designation: p.designation, unite: p.unit, prix: p.unit_price, article: p.matched_item_id }],
  );
}

/** Les mêmes postes vus comme une bibliothèque, pour matchPositions (qui ne connaît que PriceItem). */
export const commeBibliotheque = (postes: readonly PosteDuPatron[]): PriceItem[] =>
  postes.map((p) => ({ id: p.id, cfc: null, designation: p.designation, unit: p.unite, unit_price: p.prix }));

/** Les lignes à donner à l'IA : les lignes chiffrées (pas les chapitres au forfait), avec le titre de leur chapitre. */
export function positionsPourLeRapprochement(lignes: readonly LigneRecue[], chapitres: readonly ChapitreRecu[], dejaTrouvees: ReadonlySet<number> = new Set()): EstimatePosition[] {
  return lignes
    .filter((l) => l.niveau === "ligne" && l.prix_unitaire !== null && l.sorte !== "deduction" && !dejaTrouvees.has(l.rang))
    .map((l) => ({
      row: l.rang,
      position: l.numero,
      designation: [l.designation, l.complement].filter(Boolean).join(" | ").slice(0, 1000),
      context: l.chapitre !== null ? (chapitres[l.chapitre]?.titre ?? null) : null,
      quantity: l.quantite ?? 1,
      unit: l.unite,
      matched_item_id: null,
      item_label: null,
      unit_price: null,
      total: null,
      confidence: null,
      note: null,
    }));
}

/** Passe 1 : les lignes écrites comme un de ses postes (mêmes mots simplifiés, même unité connue ou même écriture). */
export function rapprochementsIdentiques(lignes: readonly LigneRecue[], postes: readonly PosteDuPatron[], origine: OrigineDuPrix): Map<number, Rapprochement> {
  const parCle = new Map<string, PosteDuPatron[]>();
  const cle = (d: string, u: string | null) => `${motsSimples(d)}|${normalizeUnit(u) ?? motsSimples(u ?? "")}`;
  for (const p of postes) parCle.set(cle(p.designation, p.unite), [...(parCle.get(cle(p.designation, p.unite)) ?? []), p]);
  const out = new Map<number, Rapprochement>();
  for (const l of lignes) {
    if (l.niveau !== "ligne" || l.prix_unitaire === null || !motsSimples(l.designation)) continue;
    const trouves = parCle.get(cle(l.designation, l.unite)) ?? [];
    // Deux postes aux mêmes mots et à des prix différents : pas « identique » (on ne choisit pas à sa place).
    if (trouves.length === 1 || (trouves.length > 1 && trouves.every((t) => t.prix === trouves[0].prix))) {
      out.set(l.rang, { origine, confiance: "identique", poste: trouves[0] });
    }
  }
  return out;
}

/** Passe 2 : ce que matchPositions a rendu (row = rang de la ligne) → des rapprochements, le poste retrouvé par son identifiant. */
export function rapprochementsDeLIA(rendues: readonly EstimatePosition[], postes: readonly PosteDuPatron[], origine: OrigineDuPrix): Map<number, Rapprochement> {
  const parId = new Map(postes.map((p) => [p.id, p]));
  const out = new Map<number, Rapprochement>();
  for (const r of rendues) {
    const p = r.matched_item_id ? parId.get(r.matched_item_id) : undefined;
    if (!p || !r.confidence) continue;
    out.set(r.row, { origine, confiance: r.confidence, poste: p, note: r.note });
  }
  return out;
}

/**
 * Un chapitre au forfait comparé à son devis pour ce chantier : les postes de son devis rangés sous chaque chapitre du devis
 * reçu (le rangement vient d'un appel à l'IA à écrire, décrit dans docs/devis-recus.md, ou de lui). `rangement` : rang du
 * poste dans son devis → rang du chapitre du devis reçu. Rend la composition de chaque élément-chapitre, et les postes de son
 * devis rangés nulle part (« chez vous seulement » : un travail que l'autre entreprise n'a pas compté, ou l'inverse).
 */
export function compositionsParChapitre(
  lignes: readonly LigneRecue[],
  postes: readonly (PosteDuPatron & { quantite: number })[],
  rangement: ReadonlyMap<number, number>,
): { rapprochements: Map<number, Rapprochement>; chezVousSeulement: (PosteDuPatron & { quantite: number })[] } {
  const parChapitre = new Map<number, Rapprochement>();
  const elementDuChapitre = new Map(lignes.filter((l) => l.niveau === "chapitre" && l.chapitre !== null).map((l) => [l.chapitre!, l.rang]));
  const chezVousSeulement: (PosteDuPatron & { quantite: number })[] = [];
  postes.forEach((p, i) => {
    const ch = rangement.get(i);
    const rang = ch === undefined ? undefined : elementDuChapitre.get(ch);
    if (rang === undefined) {
      chezVousSeulement.push(p);
      return;
    }
    const r = parChapitre.get(rang) ?? { origine: "devis" as const, confiance: "haute" as const, postes: [] };
    r.postes!.push({ poste: { id: p.id, designation: p.designation, unite: p.unite, prix: p.prix, article: p.article }, quantite: p.quantite });
    parChapitre.set(rang, r);
  });
  return { rapprochements: parChapitre, chezVousSeulement };
}

/** Les deux passes réunies : l'identique d'abord, l'IA pour le reste (l'identique n'est jamais remplacé). */
export function reunir(identiques: ReadonlyMap<number, Rapprochement>, ...autres: ReadonlyMap<number, Rapprochement>[]): Map<number, Rapprochement> {
  const out = new Map<number, Rapprochement>();
  for (const m of [...autres].reverse()) for (const [k, v] of m) out.set(k, v);
  for (const [k, v] of identiques) out.set(k, v);
  return out;
}
