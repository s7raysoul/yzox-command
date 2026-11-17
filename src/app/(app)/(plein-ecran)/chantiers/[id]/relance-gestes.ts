import type { RelanceVue } from "./relance-proposee";

// La relance proposée (lot 8, point 2), module pur : le geste que l'écran propose, et ce que dit le message après chaque geste.
// Les refus du serveur passent tels quels (« Cette relance n'est plus proposée : rechargez la page. », « Ce chantier est signé :
// il n'y a plus de relance à envoyer. ») : jamais remplacés par la phrase de réussite.

export type GesteRelance = "envoyer" | "messagerie" | "crochets" | "pas_par_email";

/** Envoi réglé : « Envoyer » (confirmé) ; sinon la messagerie ; un crochet resté, le dire ; partie par la poste, la raison. */
export function gesteDeLaRelance(r: Pick<RelanceVue, "parEmail" | "direct" | "lienMessagerie">): GesteRelance {
  if (!r.parEmail) return "pas_par_email";
  if (r.direct) return "envoyer";
  if (r.lienMessagerie) return "messagerie";
  return "crochets";
}

/** Le message après un geste : le refus du serveur tel quel (et plus long à lire), sinon son message, sinon la phrase prévue. */
export function messageApres(r: { error?: string; message?: string } | null | undefined, reussite: string): { texte: string; erreur: boolean } {
  if (r?.error) return { texte: r.error, erreur: true };
  return { texte: r?.message || reussite, erreur: false };
}
