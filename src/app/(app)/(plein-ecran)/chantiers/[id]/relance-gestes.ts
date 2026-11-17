import { relancePlusAValider, sansRechargez } from "@/followups/apres-coup";
import { isEmail } from "@/lib/validation";
import type { RelanceVue } from "./relance-proposee";

// La relance proposée (lot 8, point 2), module pur : le geste que l'écran propose, et ce que dit le message après chaque geste.
// Les refus du serveur passent tels quels (« Cette relance n'est plus proposée : rechargez la page. », « Ce chantier est signé :
// il n'y a plus de relance à envoyer. ») : jamais remplacés par la phrase de réussite.

export type GesteRelance = "envoyer" | "messagerie" | "crochets" | "pas_par_email" | "sans_destinataire";

/**
 * Envoi réglé : « Envoyer » (confirmé) ; sinon la messagerie ; un crochet resté, le dire ; partie par la poste, la raison. Sans
 * adresse : le dire (elle s'indique en corrigeant la relance), jamais « Envoyer » vers personne ni « un passage entre crochets ».
 */
export function gesteDeLaRelance(r: Pick<RelanceVue, "parEmail" | "direct" | "lienMessagerie"> & Partial<Pick<RelanceVue, "destinataire">>): GesteRelance {
  if (!r.parEmail) return "pas_par_email";
  if ("destinataire" in r && !r.destinataire?.trim()) return "sans_destinataire";
  if (r.direct) return "envoyer";
  if (r.lienMessagerie) return "messagerie";
  return "crochets";
}

/**
 * Le message après un geste : le refus du serveur (et plus long à lire), sinon son message, sinon la phrase prévue. Un refus
 * « après coup » (la relance n'est plus à valider, relancePlusAValider) se dit sans son « rechargez la page » : chaque geste
 * relit la page de lui-même. Les autres refus passent tels quels.
 */
export function messageApres(r: { error?: string; message?: string } | null | undefined, reussite: string): { texte: string; erreur: boolean } {
  if (r?.error) return { texte: relancePlusAValider(r.error) ? sansRechargez(r.error) : r.error, erreur: true };
  return { texte: r?.message || reussite, erreur: false };
}

/** Ce que le panneau « Corriger la relance » montre : l'objet, le texte et l'adresse. */
export type ChampsRelance = { objet: string; texte: string; destinataire: string };

export const champsDeLaRelance = (r: Pick<RelanceVue, "objet" | "texte" | "destinataire">): ChampsRelance => ({ objet: r.objet, texte: r.texte, destinataire: r.destinataire ?? "" });

const memes = (a: ChampsRelance, b: ChampsRelance) => a.objet === b.objet && a.texte === b.texte && a.destinataire.trim() === b.destinataire.trim();

/**
 * Le panneau ouvert, la relance relue (corrigée dans un autre onglet, relecteur) : sans saisie en cours (les champs sont ceux
 * de la relance lue à l'ouverture), il suit la relance relue ; avec une saisie, il la garde (le serveur refusera alors une
 * relance changée entre-temps, et sa phrase s'affiche). null : rien à changer.
 */
export function suivreLaRelance(lue: ChampsRelance, base: ChampsRelance, saisie: ChampsRelance): { champs: ChampsRelance; base: ChampsRelance } | null {
  if (memes(lue, base)) return null;
  if (!memes(saisie, base)) return null;
  return { champs: lue, base: lue };
}

/**
 * « Reprendre l'adresse de la lettre » dans « Corriger la relance » : l'adresse e-mail de la lettre (« À qui ») quand elle est
 * valable et pas déjà dans le champ ; null sinon (pas de geste). Le geste remplit le champ, rien de plus : rien ne s'enregistre
 * sans « Enregistrer la relance ».
 */
export function adresseAReprendre(adresseDeLaLettre: string | null | undefined, saisie: string): string | null {
  const a = adresseDeLaLettre?.trim() ?? "";
  if (!isEmail(a) || a.toLowerCase() === saisie.trim().toLowerCase()) return null;
  return a;
}

/** « La relance a changé entre-temps » sur « Enregistrer » : la saisie n'est pas perdue. */
export const SAISIE_GARDEE = "Votre saisie est gardée ci-dessous : « Enregistrer la relance » la garde, ou copiez-la avant de repartir de la relance relue.";

/** La saisie à copier : l'objet, puis le texte (et le destinataire s'il y en a un). */
export function saisieACopier(c: ChampsRelance): string {
  return [c.destinataire.trim() ? `À : ${c.destinataire.trim()}` : null, `Objet : ${c.objet}`, "", c.texte].filter((l) => l !== null).join("\n");
}
