import { formatCount } from "@/estimates/numbers";

// Carte (lot 7a) : les phrases du haut de la page (module pur). Le nombre est celui des points posés sur la carte.

/** « 48 chantiers sur la carte, publiés ces 30 derniers jours. » : les points posés, rien d'autre. */
export function phraseCarte(n: number, jours: number): string {
  // Zéro : la carte vide dessous dit pourquoi et comment élargir ; la phrase ne prétend pas qu'aucun chantier n'a de position.
  if (n === 0) return `Aucun chantier sur la carte, pour ces ${jours} derniers jours.`;
  return `${formatCount(n)} ${n > 1 ? "chantiers" : "chantier"} sur la carte, ${n > 1 ? "publiés" : "publié"} ces ${jours} derniers jours.`;
}

/**
 * À côté du bouton « Filtres » : chaque filtre posé, dans l'ordre du panneau (« Appels d'offres, Vaud, Gardés, nouveaux notés
 * moins de 5 cachés, 7 jours ») ; sans filtre : « Tous les chantiers, 30 jours ». Un filtre posé n'est jamais tu.
 */
export function phraseFiltres(sorte: string | undefined, canton: string | undefined, jours: number, etape?: string, noteMin?: string): string {
  const parties = [sorte, canton, etape, noteMin ? `nouveaux notés moins de ${noteMin} cachés` : undefined].filter(Boolean);
  const phrase = `${parties.length > 0 ? parties.join(", ") : "Tous les chantiers"}, ${jours} jours`;
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

/**
 * Les avis sans position (appels d'offres de simap, qui ne donnent pas d'adresse) : comptés toutes entreprises confondues,
 * sans les filtres d'étape ni de note (la base ne les range pas). La phrase le dit ; avec un filtre d'étape ou de note posé,
 * elle se tait (son nombre ne suivrait pas ce filtre). null : rien à dire.
 */
export function phraseSansPosition(n: number, filtreEtapeOuNote: boolean): string | null {
  if (n <= 0 || filtreEtapeOuNote) return null;
  const avis = n > 1 ? `${formatCount(n)} appels d'offres` : "1 appel d'offres";
  return `${avis} ${n > 1 ? "publiés" : "publié"} sur simap (le site des marchés publics) n'${n > 1 ? "ont" : "a"} pas de position : ${n > 1 ? "ils ne sont" : "il n'est"} pas sur la carte. Ce nombre compte toutes les entreprises confondues.`;
}

/** Le nom d'une commune sans le canton recopié entre parenthèses (« Carouge (GE) » : « Carouge ») : le canton est dit à côté. */
export function nomCommune(label: string): string {
  return label.replace(/\s*\([A-Z]{2}\)\s*$/, "").trim() || label;
}
