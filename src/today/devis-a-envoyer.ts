// « Plus tard » et « Abandonner ce devis » pour un devis prêt jamais envoyé (accueil v4), module pur.

/** Le devis peut-il encore être gardé pour plus tard ou abandonné ? null si oui, sinon le refus. */
export function refusDevisAEnvoyer(devis: { status: string; sent_at: string | null; outcome: string | null } | null): string | null {
  if (!devis) return "Devis introuvable.";
  if (devis.status !== "done" || devis.sent_at) return "Ce devis a déjà été envoyé ou n'est pas prêt.";
  if (devis.outcome === "gagne" || devis.outcome === "perdu") return "Ce devis est déjà classé.";
  return null;
}

export const PLUS_TARD = "Le devis reste à envoyer : rien ne change, il reste parmi les choses à faire.";
export const ABANDONNE = "Devis abandonné : il est classé perdu et ne sera plus proposé à l'envoi.";
