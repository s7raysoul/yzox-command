// Les refus d'application de la base pour les devis (codes YZ010 à YZ019, migrations 20261117200000 à 250000), en phrases
// claires pour l'écran : un seul endroit, module pur. Une action peut donner une phrase plus précise pour son geste
// (`precis`), jamais en inventer une pour un code absent d'ici.

export const CODES_DES_DEVIS = ["YZ010", "YZ011", "YZ012", "YZ013", "YZ014", "YZ015", "YZ016", "YZ017", "YZ018", "YZ019"] as const;
export type CodeDesDevis = (typeof CODES_DES_DEVIS)[number];

export const PHRASES_DES_REFUS: Record<CodeDesDevis, string> = {
  YZ010: "Ce devis est signé : il ne peut plus être modifié. Faites-en une copie pour le corriger ; le client signera la copie.",
  YZ011: "La preuve de la signature du client ne peut être ni modifiée ni effacée.",
  YZ012: "Un poste n'a pas de prix : donnez le prix, retirez le poste ou faites-en une option avant d'envoyer le devis. Rien n'est parti.",
  YZ013: "Un envoi de ce devis par e-mail est en cours ou attend votre confirmation : répondez-y d'abord. Rien n'a été enregistré.",
  YZ014: "Le devis a été modifié entre-temps : rechargez la page. Rien n'est parti.",
  YZ015: "Ce devis est classé « Perdu » dans le suivi : remettez-le à l'étape « Devis envoyé » avant de le renvoyer.",
  YZ016: "Cette entreprise a un devis signé : elle ne peut pas être supprimée.",
  YZ017: "Cette réponse est partie chez le client : elle ne se modifie plus.",
  // Quatrième vague (20261117230000) : un devis sans poste ne part pas.
  YZ018: "Ce devis n'a encore aucun poste : ajoutez au moins un poste avant de l'envoyer. Rien n'est parti.",
  // Décision du patron (20261117250000) : un devis déjà parti chez un client ne se supprime plus, il s'abandonne.
  YZ019: "Ce devis est parti chez le client : abandonnez-le (il reste dans Perdus avec sa raison).",
};

/** La phrase d'un refus de la base reconnu à son code (YZ010 à YZ017), ou null pour toute autre erreur. */
export function phraseDuRefus(error: { code?: string } | null | undefined, precis: Partial<Record<CodeDesDevis, string>> = {}): string | null {
  const code = error?.code;
  if (!code || !(CODES_DES_DEVIS as readonly string[]).includes(code)) return null;
  return precis[code as CodeDesDevis] ?? PHRASES_DES_REFUS[code as CodeDesDevis];
}
