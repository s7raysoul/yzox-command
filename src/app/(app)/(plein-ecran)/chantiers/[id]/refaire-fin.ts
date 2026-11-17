// Le message à la fin de « Refaire avec l'IA » (lot 8, point 4) : une nouvelle version prête, ou, quand la rédaction a été
// sautée (une autre rédaction en cours pour cette lettre : deux onglets, ou une rédaction restée en cours), la phrase du serveur
// telle quelle. Jamais « prête » quand rien n'a changé.

const PHRASE_SAUTEE = "Une rédaction est déjà en cours pour cette lettre : rien de nouveau n'a été lancé.";

export function messageDeFin(kind: string, fin: { message?: string; sautee?: boolean } | undefined): string {
  if (fin?.sautee) return fin.message?.trim() || PHRASE_SAUTEE;
  return kind === "offre" ? "Nouvelle version de l'offre prête : relisez-la." : "Nouvelle version de la lettre prête : relisez-la.";
}
