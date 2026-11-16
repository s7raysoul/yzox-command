import type { OfferContent } from "./draft";

// Refus de dernier recours avant tout départ (lot 4, parcours de l'ergonome) : une lettre de l'IA peut garder « [Nom du
// signataire] », « [Téléphone] », « [e-mail à compléter] », que la base ne reconnaît pas toujours comme passages à compléter.
// Indépendamment de la base : rien ne part tant qu'un crochet reste dans ce qui part. Aucune exception : un vrai texte de
// lettre n'a pas de crochets.

export const CROCHET_RESTANT = "Il reste un passage entre crochets dans le texte : complétez-le ou retirez-le avant d'envoyer.";
/** Le crochet est dans la signature, tirée de la fiche de l'entreprise : c'est la carte qu'il faut corriger. */
export const CROCHET_SIGNATURE = "Il reste un passage entre crochets dans la signature de l'entreprise : corrigez la carte de l'entreprise.";

/** Les passages entre crochets restés dans ces textes (« [Téléphone] », ou un crochet seul) ; vide : rien ne s'y oppose. */
export function crochetsRestants(...textes: (string | null | undefined)[]): string[] {
  return textes.flatMap((t) => [...(t ?? "").matchAll(/\[[^\]\n]{0,200}\]?|\]/g)].map((m) => m[0]));
}

/** Les textes qui partent pour cette lettre ou cette offre, selon sa façon de partir. */
export function textesQuiPartent(kind: string, channel: string | null, content: Partial<OfferContent> | null | undefined): string[] {
  const c = content ?? {};
  if (kind === "offre") return Array.isArray(c.questions) ? c.questions.filter((q): q is string => typeof q === "string") : [];
  if (channel === "courrier") return [c.cover_letter ?? ""];
  if (channel === "telephone") return [];
  return [c.email_subject ?? "", c.email_body ?? ""];
}

/** CROCHET_RESTANT si un crochet reste dans ce qui part ; null sinon. */
export function refusCrochets(kind: string, channel: string | null, content: Partial<OfferContent> | null | undefined): string | null {
  return crochetsRestants(...textesQuiPartent(kind, channel, content)).length > 0 ? CROCHET_RESTANT : null;
}

/**
 * Le refus d'un départ, avec l'endroit où corriger : CROCHET_RESTANT si un crochet reste dans ce que l'application ou le patron
 * a écrit (ecrits), CROCHET_SIGNATURE s'il est dans la signature de la fiche ; null : rien ne s'y oppose. Ce qui est repris
 * tel quel d'un avis officiel (le titre simap dans l'objet des questions, « [Lot 3] ») n'est pas dans ecrits.
 */
export function refusDesCrochets(ecrits: readonly (string | null | undefined)[], signature?: string | null): string | null {
  if (crochetsRestants(...ecrits).length > 0) return CROCHET_RESTANT;
  if (crochetsRestants(signature).length > 0) return CROCHET_SIGNATURE;
  return null;
}

/**
 * Ce qu'une relance envoie, pour le refus des crochets : son objet et son texte, sans le repère « [lien d'acceptation] » d'une
 * relance de devis (l'application le remplace par le lien, ou retire sa ligne, au moment d'envoyer : seule exception).
 */
export function ecritsDeLaRelance(objet: string | null | undefined, texte: string | null | undefined, repere = "[lien d'acceptation]"): string[] {
  return [objet ?? "", (texte ?? "").replaceAll(repere, "")];
}
