// L'adresse de la page d'un devis pour l'équipe (écrans v4, lot 5) : un seul endroit qui la fabrique, pour les alertes sur
// l'appareil, le récapitulatif, l'agenda, la recherche rapide, le Suivi, À valider et la page « gagné ». Sous Chantiers,
// jamais sous /devis (réservé aux pages du client). Module pur.

export function lienDuDevis(quoteId: string, depuis?: string | null): string {
  return `/chantiers/devis/${encodeURIComponent(quoteId)}${depuis ? `?depuis=${encodeURIComponent(depuis)}` : ""}`;
}
