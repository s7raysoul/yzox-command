// Les plans lâchés sur « Déposez ici les plans téléchargés » de la page du chantier (ordinateur) : gardés en mémoire du
// navigateur le temps d'ouvrir la feuille du nouveau devis (navigation sans rechargement), qui les reprend une seule fois et
// les ajoute par son chemin habituel (ajouterDesPlans : formats, poids et nombre vérifiés comme pour un choix de fichiers).
// Rien n'est envoyé ici ; une page rechargée entre-temps les oublie, et l'on choisit les plans à nouveau.

let enAttente: { projet: string; fichiers: File[] } | null = null;

/** Garde les plans lâchés pour le nouveau devis de ce chantier (remplace ceux d'avant). */
export function garderLesPlans(projet: string, fichiers: File[]) {
  enAttente = fichiers.length > 0 ? { projet, fichiers } : null;
}

/** Les plans gardés pour ce chantier, sans les oublier (lu au premier rendu de la feuille, qui peut se faire deux fois). */
export function voirLesPlans(projet: string | null | undefined): File[] {
  return enAttente && projet && enAttente.projet === projet ? enAttente.fichiers : [];
}

/** Oublie les plans gardés (une fois la feuille ouverte) : ils ne sont repris qu'une fois. */
export function oublierLesPlans() {
  enAttente = null;
}
