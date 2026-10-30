// Couleur de chaque étape du suivi (point devant le nom) : gris en attente, bleu en cours, orange devis, vert gagné, rouge perdu.
export const STAGE_DOTS: Record<string, string> = {
  en_attente: "bg-faint",
  reponse: "bg-accent",
  visite: "bg-accent",
  devis: "bg-warning",
  gagne: "bg-success",
  perdu: "bg-danger",
};
