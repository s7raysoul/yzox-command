import type { ChapitreImprime, LectureDevisIA } from "./lecture-devis";

// La lecture d'un long devis par tranches de pages (lot « devis reçus ») : la partie pure.
//
// La sortie de l'IA est limitée (32 000 jetons : quelques centaines de lignes). Une réponse coupée (« max_tokens ») n'est
// jamais prise pour une lecture complète. Le devis est alors relu par tranches : le TEXTE de quelques pages à la fois (tiré du
// PDF par unpdf : l'application n'a pas de quoi découper un PDF), avec une consigne qui dit quelles pages on lit ; puis les
// tranches sont recollées (un chapitre coupé par une tranche est réuni) et le recollage est contrôlé comme une lecture d'un
// coup : par les totaux (fabriquerDevis). Un recollage qui ne tombe pas juste reste en écart, et l'écran le dit. Un PDF sans
// texte (une photo, un scan) ne se lit pas par tranches : il faut le déposer en plusieurs fichiers.

/** Pages par tranche : assez peu pour que la réponse tienne, assez pour qu'un chapitre ne soit pas trop souvent coupé. */
export const PAGES_PAR_TRANCHE = 4;
/** Tranches d'un devis, au plus (un devis de 80 pages). */
export const TRANCHES_MAX = 20;
/** Moins de caractères que cela sur une tranche : pas de texte (une photo, un scan). */
export const TEXTE_MIN = 200;

export type Tranche = { de: number; a: number };

/** Les tranches de pages (numérotées depuis 1) ; null si le devis est trop long même par tranches. */
export function tranchesDe(pages: number, parTranche = PAGES_PAR_TRANCHE): Tranche[] | null {
  if (!Number.isInteger(pages) || pages < 1) return [];
  const n = Math.ceil(pages / parTranche);
  if (n > TRANCHES_MAX) return null;
  return Array.from({ length: n }, (_, i) => ({ de: i * parTranche + 1, a: Math.min(pages, (i + 1) * parTranche) }));
}

/** Ce qu'on dit à l'IA en tête d'une tranche (après la consigne habituelle). */
export function demandeDeTranche(t: Tranche, pages: number): string {
  return `Voici le texte des pages ${t.de} à ${t.a} d'un devis qui en compte ${pages}, tiré du PDF (la mise en page est perdue : les colonnes sont séparées par des espaces). Recopie seulement ce qui est sur ces pages, selon les règles. Un chapitre commencé avant ces pages et qui continue ici : recopie ses lignes sous son titre s'il est rappelé, sinon sous un chapitre au titre "". Les champs du document (entreprise, numéro, totaux) : seulement s'ils sont sur ces pages, sinon "". Ne recopie pas une récapitulation qui répète les totaux des chapitres.`;
}

const memeChapitre = (a: ChapitreImprime, b: ChapitreImprime) =>
  (b.titre.trim() === "" && b.numero.trim() === "") || (a.numero.trim() !== "" && a.numero.trim() === b.numero.trim()) || (a.titre.trim() !== "" && a.titre.trim() === b.titre.trim());

/**
 * Les tranches recollées en une lecture : les champs du document pris dans la première tranche qui les donne (les totaux le
 * plus souvent dans la dernière), les natures réunies, les chapitres mis bout à bout, un chapitre continué d'une tranche à la
 * suivante réuni (ses travaux et ses lignes ajoutés, son montant pris là où il est imprimé). Les contrôles se font ensuite
 * comme pour une lecture d'un coup.
 */
export function recoller(lectures: readonly LectureDevisIA[]): LectureDevisIA | null {
  if (lectures.length === 0) return null;
  const premiere = lectures[0];
  const doc = { ...premiere.document, rabais: [...premiere.document.rabais], nature: [...premiere.document.nature] };
  for (const l of lectures.slice(1)) {
    const d = l.document;
    for (const k of ["entreprise", "localite", "numero", "date", "commune", "monnaie", "total_lignes", "arrondi", "total_ht", "escompte_pct", "tva_pct", "tva_montant", "total_ttc"] as const) {
      if (!doc[k].trim() && d[k].trim()) doc[k] = d[k];
    }
    if (doc.rabais.length === 0 && d.rabais.length > 0) doc.rabais = [...d.rabais];
    for (const n of d.nature) if (!doc.nature.includes(n)) doc.nature.push(n);
    if (doc.type_document === "autre" && d.type_document === "devis") {
      doc.type_document = "devis";
      doc.raison_autre = "aucune";
    }
  }
  doc.nature = doc.nature.slice(0, 6);
  const chapitres: ChapitreImprime[] = [];
  for (const l of lectures) {
    l.chapitres.forEach((c, i) => {
      const dernier = chapitres[chapitres.length - 1];
      if (i === 0 && dernier && memeChapitre(dernier, c)) {
        dernier.travaux.push(...c.travaux);
        dernier.lignes.push(...c.lignes);
        if (!dernier.montant.trim() && c.montant.trim()) dernier.montant = c.montant;
        dernier.pour_information ||= c.pour_information;
        return;
      }
      chapitres.push({ ...c, travaux: [...c.travaux], lignes: [...c.lignes] });
    });
  }
  return {
    document: doc,
    chapitres,
    informations: lectures.flatMap((l) => l.informations),
    lignes_illisibles: lectures.flatMap((l) => l.lignes_illisibles),
  };
}
