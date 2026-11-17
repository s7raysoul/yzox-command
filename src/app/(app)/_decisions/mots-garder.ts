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
