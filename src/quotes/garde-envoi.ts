import { CROCHET_ESSAI, ecritsDeLaRelance, refusDesCrochets } from "@/offers/crochets";
import { porteLaMarqueEssai } from "@/offers/holes";
import { ACCEPT_LINK_MARKER } from "./email";
import { readPositions } from "./positions";
import { phraseDuRefus } from "./refus-de-la-base";

// Gardes communes à toutes les façons de faire partir un devis (e-mail, lien à partager, remis en main propre), module pur.
// Décisions du patron du 17.11.2026 : un devis dont un poste n'a pas de prix ne part pas (l'application propose de donner
// le prix, de retirer le poste ou d'en faire une option) ; un devis signé ne part plus et ne change plus (une copie, que le
// client signe à nouveau). La base refuse les mêmes cas (YZ012, YZ010 : formes du lot 5, migration 20261117200000).

/** Poste du devis de base sans prix : son rang dans le devis (celui que reçoivent les actions) et sa désignation. */
export type PosteSansPrix = { poste: number; designation: string };

/** Postes du devis de base (hors options, toujours chiffrées) sans prix unitaire, dans l'ordre du devis. */
export function postesSansPrix(positions: unknown): PosteSansPrix[] {
  return readPositions(positions).flatMap((p, poste) => (!p.option && p.unit_price === null ? [{ poste, designation: p.designation }] : []));
}

function cite(designation: string) {
  const texte = designation.replace(/\s+/g, " ").trim();
  return `« ${texte.length > 60 ? `${texte.slice(0, 59)}…` : texte} »`;
}

/**
 * Refus d'un départ quand un poste n'a pas de prix, qui nomme le ou les postes ; null si tout est chiffré. `postes` donne à
 * l'écran de quoi proposer, poste par poste, les trois issues (donnerLePrix, retirerLePoste, faireUneOption).
 */
export function refusPrixManquant(positions: unknown): { error: string; postesSansPrix: PosteSansPrix[] } | null {
  const postes = postesSansPrix(positions);
  if (postes.length === 0) return null;
  const qui =
    postes.length === 1
      ? `Le poste ${cite(postes[0].designation)} n'a pas de prix`
      : `${postes.length} postes n'ont pas de prix (${postes.slice(0, 3).map((p) => cite(p.designation)).join(", ")}${postes.length > 3 ? ", …" : ""})`;
  return { error: `${qui} : donnez le prix, retirez le poste ou faites-en une option avant d'envoyer le devis. Rien n'est parti.`, postesSansPrix: postes };
}

/**
 * Signé pour la relance, la règle de la base (follow_ups_devis_signe, 20261117260000) : signé en ligne dans la version
 * envoyée, ou sur papier. Un devis signé en v1 puis renvoyé en v2 avant le lot 5 attend la signature de la v2 : il peut
 * être relancé. Ne sert qu'aux relances ; les verrous (modifier, envoyer, supprimer) restent ceux d'estSigne.
 */
export function signePourLaRelance(q: { accepted_at: string | null; accepted_version: number | null; sent_version: number | null; signed_on_paper_on: string | null }): boolean {
  return (q.accepted_at != null && q.accepted_version === q.sent_version) || q.signed_on_paper_on != null;
}

/** Les deux refus de la base pour un devis signé (YZ010, 20261117260000), dits mot pour mot. */
export const PLUS_DE_RELANCE = "Ce devis est signé : il n'y a plus de relance à prévoir.";
export const RELANCE_CADUQUE = "Le client a signé ce devis : relance caduque.";

/**
 * La phrase d'un refus de la base autour des relances d'un devis signé : ses deux phrases à lui quand elles arrivent
 * (YZ010 porte aussi d'autres refus), sinon `autre`.
 */
export function refusDeRelance(error: { code?: string; message?: string } | null | undefined, autre: string): string {
  if (error?.code === "YZ010" && error.message?.includes("plus de relance à prévoir")) return PLUS_DE_RELANCE;
  if (error?.code === "YZ010" && error.message?.includes("relance caduque")) return RELANCE_CADUQUE;
  return autre;
}

/** Le refus pour un devis signé (accepted_at posé) : il ne part plus, ne change plus, ne se supprime pas. */
export const DEVIS_SIGNE = "Ce devis est signé : il ne peut plus être modifié. Faites-en une copie pour le corriger ; le client signera la copie.";
export const DEVIS_SIGNE_ENVOI = "Ce devis est signé : il ne repart plus. Faites-en une copie pour le corriger ; le client signera la copie.";
export const DEVIS_SIGNE_SUPPRESSION = "Ce devis est signé : il ne peut pas être supprimé.";

export const DEVIS_GAGNE_SUPPRESSION = "Ce devis est noté gagné : il ne peut pas être supprimé.";
export const SIGNE_OU_GAGNE_SUPPRESSION = "Ce devis vient d'être signé ou noté gagné : il ne peut pas être supprimé. Rechargez la page.";

/** Un devis déjà parti chez un client ne se supprime pas : il s'abandonne (décision du patron du 17.11.2026). */
export const DEVIS_ENVOYE_SUPPRESSION = "Ce devis est parti chez le client : abandonnez-le (il reste dans Perdus avec sa raison).";

/**
 * Refus de « Supprimer ce devis » : signé en ligne ou sur papier, noté gagné à la main, puis déjà parti chez un client
 * (`sent_at`, ou `envoye` : une ligne dans le journal des envois) ; null sinon : seul un devis jamais envoyé se supprime.
 */
export function refusSuppression(
  quote: { accepted_at: string | null; signed_on_paper_on?: string | null; outcome?: string | null; sent_at?: string | null },
  envoye = false,
): string | null {
  if (quote.accepted_at !== null || quote.signed_on_paper_on) return DEVIS_SIGNE_SUPPRESSION;
  if (quote.outcome === "gagne") return DEVIS_GAGNE_SUPPRESSION;
  if (quote.sent_at || envoye) return DEVIS_ENVOYE_SUPPRESSION;
  return null;
}

/**
 * Le devis est-il signé par le client : en ligne (quelle que soit la version) ou sur papier (noté par l'équipe) ? La
 * colonne de la signature sur papier est exigée : une lecture qui l'oublie ne compile pas.
 */
export function estSigne(quote: { accepted_at: string | null; signed_on_paper_on: string | null }): boolean {
  return quote.accepted_at != null || quote.signed_on_paper_on != null;
}

/**
 * Refus de la base reconnus à leur code (YZ010 à YZ017, phrases de refus-de-la-base.ts) ; `signe` : la phrase du devis
 * signé pour ce geste. null pour toute autre erreur.
 */
export function refusDeLaBase(error: { code?: string } | null | undefined, signe: string = DEVIS_SIGNE): string | null {
  return phraseDuRefus(error, { YZ010: signe });
}

/**
 * La garde d'essai d'un devis, avec les mots de celle de la lettre (CROCHET_ESSAI) : rien ne part avec la marque [Essai], ni le
 * devis, ni sa relance, ni la réponse à une question de son client (une seule phrase pour tout ce qui part d'un devis).
 */
export const DEVIS_D_ESSAI = "Ce devis porte la marque [Essai] : un devis d'essai ne part pas.";

/** Ce qui, d'un devis, porte la marque d'un essai : le client, le titre, ses textes et ses postes. */
export type ChampsDEssai = {
  client_name?: string | null;
  client_address?: string | null;
  client_email?: string | null;
  title?: string | null;
  description?: string | null;
  remarks?: string | null;
  intro_text?: string | null;
  terms_text?: string | null;
  positions?: unknown;
};

/**
 * La garde d'essai d'un devis (comme pour une lettre, une relance, une réponse) : la marque [Essai] dans le nom, l'adresse ou
 * l'e-mail du client, le titre, la description, les remarques, l'introduction, les conditions, la désignation ou la note d'un
 * poste, ou dans les textes donnés (l'objet et le message de l'e-mail) ; DEVIS_D_ESSAI, sinon null.
 */
export function refusEssaiDuDevis(q: ChampsDEssai, ...textes: (string | null | undefined)[]): string | null {
  const postes = q.positions === undefined || q.positions === null ? [] : readPositions(q.positions).flatMap((p) => [p.designation, p.note]);
  return porteLaMarqueEssai(q.client_name, q.client_address, q.client_email, q.title, q.description, q.remarks, q.intro_text, q.terms_text, ...postes, ...textes)
    ? DEVIS_D_ESSAI
    : null;
}

/** Les colonnes d'un devis que lit sa garde d'essai (pour un select PostgREST). */
export const COLONNES_D_ESSAI_DU_DEVIS = "client_name, client_address, client_email, title, description, remarks, intro_text, terms_text, positions";

/**
 * Refus d'un départ (e-mail, lien à partager, remis en main propre), dans cet ordre : devis d'essai (la marque [Essai]), devis
 * signé, devis envoyé puis classé « Perdu », aucun poste (ou seulement des options), poste sans prix ; null si rien ne s'y
 * oppose. Les mêmes trois façons de partir l'appellent, avant toute écriture.
 */
export function refusAuDepart(
  quote: {
    accepted_at: string | null;
    signed_on_paper_on: string | null;
    sent_at: string | null;
    outcome: string | null;
    positions: unknown;
  } & ChampsDEssai,
): { error: string; postesSansPrix?: PosteSansPrix[] } | null {
  const essai = refusEssaiDuDevis(quote);
  if (essai) return { error: essai };
  if (estSigne(quote)) return { error: DEVIS_SIGNE_ENVOI };
  if (quote.sent_at && quote.outcome === "perdu") {
    return { error: "Ce devis est classé « Perdu » dans le suivi : remettez-le à l'étape « Devis envoyé » avant de le renvoyer." };
  }
  if (sansPoste(quote.positions)) return { error: AUCUN_POSTE };
  return refusPrixManquant(quote.positions);
}

/** Refus d'un devis qui n'a aucun poste du devis de base (rien, ou seulement des options) : il partirait à CHF 0.00. */
export const AUCUN_POSTE = "Ce devis n'a encore aucun poste : ajoutez au moins un poste avant de l'envoyer. Rien n'est parti.";

/** Le devis de base n'a aucun poste (vide, ou seulement des options). */
export function sansPoste(positions: unknown): boolean {
  return readPositions(positions).every((p) => p.option === true);
}

/** Refus d'un e-mail de devis qui porte encore un passage à compléter « […] » ; seul le repère du lien est permis. */
export function refusDuMessage(subject: string, body: string): string | null {
  const crochets = refusDesCrochets(ecritsDeLaRelance(subject, body, ACCEPT_LINK_MARKER));
  // La marque [Essai] dans l'e-mail : les mots du devis, pas ceux de la lettre.
  if (crochets === CROCHET_ESSAI) return DEVIS_D_ESSAI;
  return crochets ? `${crochets} Rien n'est parti.` : null;
}
