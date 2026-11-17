import { ENVOI_EN_COURS } from "./texte-envoi";

// « Refaire avec l'IA » une lettre ou une offre (lot 8, point 4), module pur : quand le geste est refusé, et pourquoi, en mots.
// Un geste du patron, jamais automatique : jamais sur une lettre partie (ou postée, ou en cours d'envoi), jamais sur une offre
// déposée, jamais deux fois d'affilée (une rédaction déjà en cours pour cette entreprise sur ce chantier).

export type LettreARefaire = {
  kind: string;
  status: string;
  sent_at: string | null;
  send_error: string | null;
  depose_le: string | null;
  /** Une lettre par la poste « prête » est au courrier à poster (ou imprimée) : elle ne se corrige pas, elle ne se refait pas. */
  channel?: string | null;
};

export function refusDeRefaire(d: LettreARefaire | null, redactionEnCours: boolean): string | null {
  if (redactionEnCours) return "Une rédaction par l'IA est déjà en cours : attendez qu'elle finisse.";
  if (!d) return "Rien à refaire : la lettre n'est pas encore préparée.";
  const quoi = d.kind === "offre" ? "offre" : "lettre";
  if (d.send_error === ENVOI_EN_COURS) return `Un envoi de cette ${quoi} est en cours ou n'est pas confirmé : elle ne se refait pas.`;
  if (d.status === "envoye" || d.sent_at) return d.kind === "offre" ? "Cette offre est partie : elle ne se refait pas." : "Cette lettre est partie : elle ne se refait pas.";
  if (d.depose_le) return "Cette offre est déposée : retirez d'abord le dépôt pour la refaire.";
  if (d.status === "ignore") return `Cette ${quoi} est mise de côté : elle ne se refait pas.`;
  if (d.channel === "courrier" && d.status === "pret") return AU_COURRIER;
  return null;
}

/** Une lettre par la poste au courrier à poster (ou imprimée) : comme « Corriger le texte », elle ne se refait pas. */
export const AU_COURRIER = "Cette lettre est au courrier à poster : retirez-la du courrier pour la refaire.";

/** Ce que dit la confirmation : ce qui sera perdu, et ce qui est gardé. */
export function ceQuiSeraPerdu(kind: string): string {
  const quoi = kind === "offre" ? "L'offre actuelle (ses textes, ses pièces, ses questions)" : "La lettre actuelle";
  // « Personne n'a répondu » et sa date de rappel ne sont pas effacés (createDraft, refaire) : rien à en dire.
  // Une offre n'a pas de « destinataire » pour le patron : c'est l'adresse de l'adjudicateur (celle des questions).
  const garde = kind === "offre" ? "L'adresse de l'adjudicateur corrigée à la main est gardée." : "Un destinataire corrigé à la main est gardé.";
  return `${quoi} sera remplacée par une nouvelle version. Les corrections faites à la main seront perdues. ${garde}`;
}
