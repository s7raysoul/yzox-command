// L'adresse d'une lettre (prise de contact) ou d'une offre (appel d'offres) dans la nouvelle interface, sous son chantier :
// la seule règle, pour l'accueil, les Délais, le calendrier abonné, l'e-mail du matin, les Statistiques et les fiches.
// kind : offer_drafts.kind (« offre » ; tout le reste est une lettre).

export function lienDeLaLettre(d: { kind: string | null | undefined; project_id: string; company_id: string }, depuis?: string | null): string {
  const sorte = d.kind === "offre" ? "offre" : "lettre";
  const chemin = `/chantiers/${encodeURIComponent(d.project_id)}/${sorte}/${encodeURIComponent(d.company_id)}`;
  return depuis ? `${chemin}?depuis=${encodeURIComponent(depuis)}` : chemin;
}
