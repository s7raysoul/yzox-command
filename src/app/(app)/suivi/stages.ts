// Couleur de chaque étape du suivi (point devant le nom) : gris en attente, encre en cours (le bleu plan reste aux liens et à
// la sélection), orange devis, vert gagné, rouge perdu.
export const STAGE_DOTS: Record<string, string> = {
  en_attente: "bg-faint",
  reponse: "bg-fg-2",
  visite: "bg-fg-2",
  devis: "bg-warning",
  gagne: "bg-success",
  perdu: "bg-danger",
};
