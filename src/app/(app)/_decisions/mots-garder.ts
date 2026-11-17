// Les mots du panneau « pour qui » d'un « Garder » (module pur) : pour un appel d'offres, ceux du bouton qui l'ouvre (« Oui,
// préparer l'offre ») ; pour une mise à l'enquête, « Garder … pour ». Partout où ce panneau sert (accueil, liste, page d'un
// chantier, tour).

export function motsDuPanneauGarder(o: { appelDOffres: boolean; lieu: string | null; coches: string | null }): { titre: string; bouton: string } {
  if (o.appelDOffres) {
    return {
      titre: o.lieu ? `Préparer l'offre pour ${o.lieu} : pour qui ?` : "Préparer l'offre : pour qui ?",
      bouton: o.coches ? `Préparer l'offre pour ${o.coches}` : "Choisissez au moins une entreprise",
    };
  }
  return {
    titre: o.lieu ? `Garder ${o.lieu} pour` : "Garder pour",
    bouton: o.coches ? `Garder pour ${o.coches}` : "Choisissez au moins une entreprise",
  };
}

/**
 * Pour qui vaut un écart ou un report en « Toutes » (le haut du panneau « Non »), avec les entreprises cochées : leurs noms quand
 * il y en a deux au plus ; au-delà, le nombre, et les bien notées (4 ou 5) nommées avec leur note quand il y en a une ou deux
 * (ergonome 2 : « Pour les 5 entreprises, Charpente (5/5) comprise », jamais « dont 1 notée 4 ou 5 » sans dire laquelle). Toutes
 * les entreprises du groupe : « Pour vos 5 entreprises ».
 */
export function pourLesCochees(o: {
  notes: readonly { entreprise: string; note: number | null }[];
  coches: readonly string[];
  /** Le nombre d'entreprises de l'écran (toutes cochées : « vos 5 entreprises »). */
  total: number;
  nom: (id: string) => string | null;
  noms: (ids: readonly string[]) => string;
}): string {
  const n = o.coches.length;
  if (n === 0) return "Cochez au moins une entreprise.";
  if (n <= 2) return `Pour ${o.noms(o.coches)}`;
  const tete = n >= o.total ? `Pour vos ${n} entreprises` : `Pour les ${n} entreprises`;
  const fortes = o.notes
    .filter((x) => o.coches.includes(x.entreprise) && (x.note ?? -1) >= 4)
    .sort((a, b) => (b.note ?? -1) - (a.note ?? -1));
  if (fortes.length === 0 || fortes.length === n) return tete;
  if (fortes.length <= 2) {
    const nommees = fortes.map((x) => `${o.nom(x.entreprise) ?? "une entreprise"} (${x.note}/5)`);
    return `${tete}, ${nommees.join(" et ")} ${fortes.length > 1 ? "comprises" : "comprise"}`;
  }
  return `${tete}, dont ${fortes.length} notées 4 ou 5`;
}
