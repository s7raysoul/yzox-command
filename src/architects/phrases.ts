// Ce que dit l'écran à la fin d'une recherche des coordonnées (module pur) : le bouton d'une fiche, ou un passage entier
// (« Chercher les coordonnées maintenant », la tâche du matin). Des mots simples, des nombres justes.

const s = (n: number, un: string, plusieurs: string) => (n > 1 ? plusieurs : un);
export const dollars = (n: number) => `${n.toFixed(2).replace(".", ",")} $`;

export type ResultatUneFiche = {
  found: boolean;
  foundPhone?: boolean;
  email?: string | null;
  phone?: string | null;
  filled?: number;
  note?: string;
  skipped?: string;
  coutUsd?: number;
};

/** La recherche d'une seule fiche. */
export function phraseRechercheUneFiche(r: ResultatUneFiche): string {
  if (r.skipped) return r.skipped;
  const trouves = [r.found && r.email ? `e-mail ${r.email}` : null, r.foundPhone && r.phone ? `téléphone ${r.phone}` : null].filter(Boolean);
  const filled = r.filled ?? 0;
  const lettres = filled > 0 ? ` ${filled} ${s(filled, "lettre complétée", "lettres complétées")}.` : "";
  if (trouves.length === 0) return `Aucune coordonnée officielle trouvée.${r.note ? ` ${r.note}` : ""}`;
  return `Trouvé : ${trouves.join(", ")}.${lettres}`;
}

export type ResultatPassage = {
  searched?: number;
  found?: number;
  foundPhone?: number;
  nothing?: number;
  failed?: number;
  filled?: number;
  remaining?: number;
  linked?: number;
  spentUsd?: number;
  resteUsd?: number | null;
  arret?: string;
  errors?: string[];
  skipped?: string;
};

/** Un passage entier. */
export function phrasePassageArchitectes(r: ResultatPassage): string {
  if (r.skipped) return r.skipped;
  const { searched = 0, found = 0, foundPhone = 0, nothing = 0, failed = 0, filled = 0, remaining = 0, linked = 0, errors = [] } = r;
  if (searched === 0) {
    if (r.arret) return r.arret;
    if (errors.length > 0) return `Aucune recherche aboutie : ${errors[0]}`;
    if (linked === 1) return "1 projet relié à son architecte ; aucune coordonnée à chercher.";
    return linked > 1 ? `${linked} projets reliés à leur architecte ; aucune coordonnée à chercher.` : "Aucune coordonnée à chercher.";
  }
  return [
    `${searched} ${s(searched, "fiche cherchée", "fiches cherchées")} : ${found} ${s(found, "e-mail trouvé", "e-mails trouvés")}, ${foundPhone} ${s(foundPhone, "téléphone trouvé", "téléphones trouvés")}, ${nothing} sans rien${failed > 0 ? `, ${failed} ${s(failed, "échec", "échecs")}` : ""}.`,
    filled > 0 ? `${filled} ${s(filled, "lettre complétée", "lettres complétées")}.` : "",
    `Dépensé : ${dollars(r.spentUsd ?? 0)}${typeof r.resteUsd === "number" ? ` ; reste du plafond : ${dollars(r.resteUsd)}` : ""}.`,
    r.arret ?? "",
    remaining > 0 ? `${remaining} ${s(remaining, "fiche encore en attente", "fiches encore en attente")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Qui a lancé une recherche (architectes_recherches.declenchee_par) : le mot court des Réglages, et la fin de phrase de la
 * fiche. « session » (20261212100000) : le rapport rendu par la session de travail, vérifié par l'application, sans coût.
 */
export const DECLENCHEURS: Record<string, { court: string; phrase: string }> = {
  matin: { court: "Matin", phrase: "par la recherche du matin" },
  bouton: { court: "Bouton", phrase: "au bouton de la fiche" },
  essai: { court: "Essai", phrase: "pendant un essai" },
  session: { court: "Session (sans coût)", phrase: "depuis la session de travail (sans coût)" },
};

/** « Dernière recherche il y a 2 h, depuis la session de travail (sans coût) » ; déclencheur inconnu : sans la fin. */
export function phraseDerniereRecherche(quand: string, declencheePar: string | null | undefined, debut = "Dernière recherche"): string {
  const par = declencheePar ? DECLENCHEURS[declencheePar]?.phrase : undefined;
  return `${debut} ${quand}${par ? `, ${par}` : ""}`;
}
