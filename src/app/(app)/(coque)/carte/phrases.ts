import { formatCount } from "@/estimates/numbers";

// Carte (lot 7a) : les phrases du haut de la page (module pur). Le nombre est celui des points posés sur la carte.

/** « 48 chantiers sur la carte, publiés ces 30 derniers jours. » ; avec les « peut-être », il le dit. */
export function phraseCarte(n: number, jours: number, avecPeutEtre: boolean): string {
  if (n === 0) return `Aucun chantier publié ces ${jours} derniers jours n'a de position sur la carte.`;
  const chantiers = `${formatCount(n)} ${n > 1 ? "chantiers" : "chantier"}`;
  const quoi = avecPeutEtre ? " (ceux « peut-être pour vous » compris)" : "";
  return `${chantiers} sur la carte${quoi}, publiés ces ${jours} derniers jours.`;
}

/** Au téléphone, à côté du bouton « Filtres » : « Appels d'offres, Vaud, 7 jours » ; sans filtre : « Tout, 30 jours ». */
export function phraseFiltres(sorte: string | undefined, canton: string | undefined, jours: number): string {
  const parties = [sorte, canton].filter(Boolean);
  return `${parties.length > 0 ? parties.join(", ") : "Tous les chantiers"}, ${jours} jours`;
}

/** Le nom d'une commune sans le canton recopié entre parenthèses (« Carouge (GE) » : « Carouge ») : le canton est dit à côté. */
export function nomCommune(label: string): string {
  return label.replace(/\s*\([A-Z]{2}\)\s*$/, "").trim() || label;
}
