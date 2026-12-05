// Ce que dit l'écran à la fin d'une recherche des coordonnées (module pur) : le bouton d'une fiche, ou un passage entier
// (« Chercher les coordonnées maintenant », la tâche du matin). Des mots simples, des nombres justes.

const s = (n: number, un: string, plusieurs: string) => (n > 1 ? plusieurs : un);
export const dollars = (n: number) => `${n.toFixed(2).replace(".", ",")} $`;

export type ResultatUneFiche = {
  found: boolean;
  /** Le registre du commerce a été lu par l'application (recherche complète, même sans IA). */
  registreLu?: boolean;
  foundPhone?: boolean;
  email?: string | null;
  phone?: string | null;
  filled?: number;
  note?: string;
  skipped?: string;
  coutUsd?: number;
  /** Tout trouvé sans IA (l'adresse du site) : aucun coût. */
  sansIA?: boolean;
  essais?: { sitesEssayes?: string[]; site?: string | null; pagesLues?: number; siteAVerifier?: string | null; sansEssai?: "nom" | "personne" | "nom_de_personne"; ia?: { recherches: number; pages: number } };
  propositions?: number;
  /** L'étape sans IA a été faite, l'IA n'est pas partie : pourquoi. */
  iaPasPartie?: string;
  /** La recherche complète (« Tout chercher sur ce bureau », v4.13). */
  complete?: boolean;
  /** Le dossier de la recherche complète a été gardé et n'est pas vide. */
  dossierGarde?: boolean;
  /** Le bouton d'une fiche qui n'est pas un bureau : la recherche légère des coordonnées professionnelles. */
  pasUnBureau?: boolean;
};

/** Le domaine d'une adresse, sans « www. » ; l'adresse telle quelle si elle est illisible. */
function domaineDe(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Ce qui a été essayé, en une phrase (« Site lu : dupont.ch, 3 pages. L'IA a cherché : 2 recherches web, 1 page ouverte. »). */
export function phraseDesEssais(e: ResultatUneFiche["essais"]): string {
  if (!e) return "";
  const morceaux: string[] = [];
  const pages = e.pagesLues ?? 0;
  if (e.site) morceaux.push(`Site lu : ${domaineDe(e.site)}, ${pages} ${s(pages, "page", "pages")}.`);
  else if (e.siteAVerifier) morceaux.push(`Site trouvé d'après le nom : ${domaineDe(e.siteAVerifier)} (${pages} ${s(pages, "page lue", "pages lues")}), sans la rue de la fiche : à vérifier.`);
  else if (e.sansEssai === "personne") morceaux.push("Aucune adresse de site devinée : ce n'est pas un bureau (une personne, ou une fiche « à classer »).");
  else if (e.sansEssai === "nom_de_personne") morceaux.push("Le nom du bureau est celui d'une personne : aucune adresse de site n'est devinée.");
  else if (e.sansEssai === "nom") morceaux.push("Aucune adresse de site n'a pu être tirée du nom (trop court, ou fait de chiffres et de mots du métier).");
  else if (e.sitesEssayes?.length) {
    const n = e.sitesEssayes.length;
    morceaux.push(`${s(n, "Adresse du site essayée", "Adresses du site essayées")} : ${e.sitesEssayes.slice(0, 4).join(", ")}${n > 4 ? "…" : ""} (${n > 1 ? "aucune ne porte" : "elle ne porte pas"} le nom et la localité).`);
  }
  if (e.ia) morceaux.push(`L'IA a cherché : ${e.ia.recherches} ${s(e.ia.recherches, "recherche web", "recherches web")}, ${e.ia.pages} ${s(e.ia.pages, "page ouverte", "pages ouvertes")}.`);
  return morceaux.join(" ");
}

/** « 2 coordonnées trouvées à vérifier sur la fiche. » ; rien : « ». */
export function phraseDesPropositions(n: number | undefined): string {
  if (!n) return "";
  return `${n} ${s(n, "coordonnée trouvée", "coordonnées trouvées")}, à vérifier sur la fiche.`;
}

/** La recherche d'une seule fiche : ce qui a été trouvé, sinon ce qui a été essayé et ce qui reste à vérifier. */
export function phraseRechercheUneFiche(r: ResultatUneFiche): string {
  if (r.pasUnBureau) {
    return `Ce n'est pas un bureau : seules ses coordonnées professionnelles ont été cherchées. ${phraseRechercheUneFiche({ ...r, pasUnBureau: false })}`;
  }
  const essais = phraseDesEssais(r.essais);
  const propositions = phraseDesPropositions(r.propositions);
  const google = "Vous pouvez aussi la chercher vous-même : « Voir sur Google » sur la fiche.";
  // Pas partie (plafond, déjà en cours…) après l'étape sans IA : ce qui a été essayé, et chercher soi-même.
  if (r.skipped) return [r.skipped, essais, propositions, r.essais && !r.found && !r.foundPhone ? google : ""].filter(Boolean).join(" ");
  // L'étape sans IA faite, l'IA pas partie (plafond, clé) : ce qui a été trouvé ou essayé, puis pourquoi l'IA n'est pas partie.
  if (r.iaPasPartie) {
    const vus = [r.found && r.email ? `e-mail ${r.email}` : null, r.foundPhone && r.phone ? `téléphone ${r.phone}` : null].filter(Boolean);
    // Le registre lu (recherche complète, chemin gratuit) : le dire, plutôt que « rien ».
    const registre = r.registreLu ? "Registre du commerce lu." : "";
    const rien = r.registreLu ? "Pas de coordonnées vérifiées sans IA." : "Rien de vérifié sans IA.";
    return [registre, vus.length ? `Trouvé sans IA : ${vus.join(", ")}.` : rien, essais, propositions, r.iaPasPartie, vus.length ? "" : google].filter(Boolean).join(" ");
  }
  const trouves = [r.found && r.email ? `e-mail ${r.email}` : null, r.foundPhone && r.phone ? `téléphone ${r.phone}` : null].filter(Boolean);
  const filled = r.filled ?? 0;
  const lettres = filled > 0 ? `${filled} ${s(filled, "lettre complétée", "lettres complétées")}.` : "";
  if (r.complete) {
    return [
      r.dossierGarde ? "Recherche complète faite : ce qu'elle a appris est sur la fiche." : "Recherche complète faite : rien de plus sur le registre du commerce ni sur le bureau.",
      trouves.length ? `Trouvé : ${trouves.join(", ")}.` : "",
      lettres,
      propositions,
      typeof r.coutUsd === "number" && r.coutUsd > 0 ? `Coût : ${dollars(r.coutUsd)}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (trouves.length === 0) {
    return ["Aucune coordonnée vérifiée.", essais, propositions, google].filter(Boolean).join(" ");
  }
  return [`Trouvé : ${trouves.join(", ")}.`, r.sansIA ? "Lu sur le site du bureau, sans IA ni coût." : "", lettres, propositions].filter(Boolean).join(" ");
}

export type ResultatPassage = {
  searched?: number;
  /** Dont celles faites sans IA (0 $). */
  sansIA?: number;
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
  const { searched = 0, sansIA = 0, found = 0, foundPhone = 0, nothing = 0, failed = 0, filled = 0, remaining = 0, linked = 0, errors = [] } = r;
  if (searched === 0) {
    if (r.arret) return r.arret;
    if (errors.length > 0) return `Aucune recherche aboutie : ${errors[0]}`;
    if (linked === 1) return "1 projet relié à son architecte ; aucune coordonnée à chercher.";
    return linked > 1 ? `${linked} projets reliés à leur architecte ; aucune coordonnée à chercher.` : "Aucune coordonnée à chercher.";
  }
  return [
    `${searched} ${s(searched, "fiche cherchée", "fiches cherchées")}${sansIA > 0 ? ` (${sansIA} sans IA, sans coût ; ${searched - sansIA} par l'IA)` : ""} : ${found} ${s(found, "e-mail trouvé", "e-mails trouvés")}, ${foundPhone} ${s(foundPhone, "téléphone trouvé", "téléphones trouvés")}, ${nothing} sans rien${failed > 0 ? `, ${failed} ${s(failed, "échec", "échecs")}` : ""}.`,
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
  sans_ia: { court: "Sans IA (sans coût)", phrase: "sur le site du bureau, sans IA (sans coût)" },
  complete: { court: "Complète", phrase: "par la recherche complète (« Tout chercher »)" },
};

/** « Dernière recherche il y a 2 h, depuis la session de travail (sans coût) » ; déclencheur inconnu : sans la fin. */
export function phraseDerniereRecherche(quand: string, declencheePar: string | null | undefined, debut = "Dernière recherche"): string {
  const par = declencheePar ? DECLENCHEURS[declencheePar]?.phrase : undefined;
  return `${debut} ${quand}${par ? `, ${par}` : ""}`;
}
