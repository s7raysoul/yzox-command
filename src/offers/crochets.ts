import type { OfferContent } from "./draft";
import { crochetsDuTexte, estMarqueEssai, horsPassage, porteLaMarqueEssai } from "./holes";

// Refus de dernier recours avant tout départ (lot 4) : rien ne part tant qu'il reste, dans ce qui part, un passage à compléter
// (la règle de la base, src/offers/holes.ts, migration 20261116190000 : tout crochet, sauf « [ ] », « […] », « [sic] », un
// renvoi chiffré, un lien « [texte](adresse) ») ou la marque « [Essai] », qui a sa phrase. Le message cite le crochet trouvé.

/** La marque des lettres d'essai : elle ne part jamais (ce n'est pas un passage à compléter, mais rien ne part avec elle). */
export const CROCHET_ESSAI = "Ce texte porte la marque [Essai] : une lettre d'essai ne part pas.";

const cite = (jeton: string) => (jeton.length > 60 ? `${jeton.slice(0, 59)}…` : jeton);
/** « Il reste « [Lot 3] » dans le texte : complétez-le ou retirez les crochets. » */
export const crochetRestant = (jeton: string) => `Il reste « ${cite(jeton)} » dans le texte : complétez-le ou retirez les crochets.`;
/** Le crochet est dans la signature, tirée de la fiche de l'entreprise : c'est la carte qu'il faut corriger. */
export const crochetDansLaSignature = (jeton: string) => `Il reste « ${cite(jeton)} » dans la signature de l'entreprise : corrigez la carte de l'entreprise.`;

/** Les crochets restés dans ces textes qui retiennent un départ (les passages à compléter, et « [Essai] ») ; vide : rien. */
export function crochetsRestants(...textes: (string | null | undefined)[]): string[] {
  return textes.flatMap((t) => crochetsDuTexte(t).filter((c) => !horsPassage(c) || estMarqueEssai(c)).map((c) => c.jeton));
}

/** Les textes qui partent pour cette lettre ou cette offre, selon sa façon de partir. */
export function textesQuiPartent(kind: string, channel: string | null, content: Partial<OfferContent> | null | undefined): string[] {
  const c = content ?? {};
  if (kind === "offre") return Array.isArray(c.questions) ? c.questions.filter((q): q is string => typeof q === "string") : [];
  if (channel === "courrier") return [c.cover_letter ?? ""];
  if (channel === "telephone") return [];
  return [c.email_subject ?? "", c.email_body ?? ""];
}

/** Le refus si un crochet reste dans ce qui part ; null sinon. */
export function refusCrochets(kind: string, channel: string | null, content: Partial<OfferContent> | null | undefined): string | null {
  return refusDesCrochets(textesQuiPartent(kind, channel, content));
}

const ESSAI = /^\[\s*essai\s*\]$/i;

/**
 * Le refus d'un départ, avec le crochet trouvé et l'endroit où corriger : CROCHET_ESSAI pour une lettre d'essai, sinon
 * crochetRestant s'il reste dans ce que l'application ou le patron a écrit (ecrits), crochetDansLaSignature s'il est dans la
 * signature de la fiche ; null : rien ne s'y oppose. Ce qui est repris tel quel d'un avis officiel (le titre simap dans l'objet
 * des questions, « [Lot 3] ») n'est pas dans ecrits.
 */
export function refusDesCrochets(ecrits: readonly (string | null | undefined)[], signature?: string | null): string | null {
  const dansLeTexte = crochetsRestants(...ecrits);
  const dansLaSignature = crochetsRestants(signature);
  // Une lettre d'essai : la phrase qui le dit, plutôt que « complétez-le ».
  if ([...dansLeTexte, ...dansLaSignature].some((c) => ESSAI.test(c))) return CROCHET_ESSAI;
  if (dansLeTexte.length > 0) return crochetRestant(dansLeTexte[0]);
  if (dansLaSignature.length > 0) return crochetDansLaSignature(dansLaSignature[0]);
  return null;
}

/**
 * Ce qu'une relance envoie, pour le refus des crochets : son objet et son texte. repere : le repère « [lien d'acceptation] »
 * d'une relance DE DEVIS, que l'application remplace par le lien (ou dont elle retire la ligne) au moment d'envoyer, seule
 * exception ; null pour une relance de lettre, où il partirait tel quel.
 */
export function ecritsDeLaRelance(objet: string | null | undefined, texte: string | null | undefined, repere: string | null): string[] {
  return [objet ?? "", repere ? (texte ?? "").replaceAll(repere, "") : (texte ?? "")];
}

/** Ce qui, d'une lettre ou d'une offre, porte la marque d'un essai : ses textes (tous les canaux) et son destinataire. */
export type LettreDEssai = { content?: unknown; recipient_name?: string | null; recipient_address?: string | null };

/**
 * La garde d'essai de ce qui part d'une lettre ou d'une offre (sa relance) : la marque [Essai] dans la lettre elle-même (l'objet,
 * le texte, la lettre par la poste, les questions, le nom ou l'adresse du destinataire), même quand la relance ne la porte pas ;
 * CROCHET_ESSAI, sinon null.
 */
export function refusEssaiDeLaLettre(d: LettreDEssai | null | undefined): string | null {
  if (!d) return null;
  const c = (d.content && typeof d.content === "object" ? d.content : {}) as Partial<OfferContent>;
  const questions = Array.isArray(c.questions) ? c.questions : [];
  return porteLaMarqueEssai(c.email_subject, c.email_body, c.cover_letter, ...questions, d.recipient_name, d.recipient_address) ? CROCHET_ESSAI : null;
}
