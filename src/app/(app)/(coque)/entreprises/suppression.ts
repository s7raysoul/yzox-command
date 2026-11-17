// Suppression d'une entreprise (lot 7b), sans dépendre de Next ni de Supabase : l'action serveur (deleteCompany) lui donne ses
// accès, les tests lui en donnent de faux. Réservée aux administrateurs : un membre est refusé avant toute écriture, rien
// n'est retiré (ni documents, ni logo, ni fiche).

export const SUPPRESSION_RESERVEE = "Seul un administrateur peut supprimer une entreprise.";
export const FICHIERS_RESTES = "Des fichiers de l'entreprise (documents ou logo) n'ont pas pu être supprimés : l'entreprise n'est pas supprimée. Réessayez.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AccesSuppression = {
  /** La personne connectée est-elle administrateur (profil lu côté serveur) ? */
  estAdministrateur(): Promise<boolean>;
  /** Chemins des fichiers du dossier administratif de l'entreprise (dépôt « documents »). */
  cheminsDocuments(companyId: string): Promise<string[]>;
  /** Rend les chemins restés (une liste vide : tout est parti). */
  retirerDocuments(chemins: string[]): Promise<{ restes: string[] }>;
  /** Chemin du logo (dépôt des logos), ou null. */
  cheminLogo(companyId: string): Promise<string | null>;
  retirerLogo(chemin: string): Promise<{ restes: string[] }>;
  /** Supprime la fiche (la base efface le reste en cascade) ; rend une erreur en mots si elle refuse. */
  supprimerFiche(companyId: string): Promise<{ error?: string }>;
};

export async function supprimerEntreprise(companyId: string, acces: AccesSuppression): Promise<{ error?: string; supprimee?: true }> {
  if (typeof companyId !== "string" || !UUID.test(companyId)) return { error: "Entreprise introuvable." };
  if (!(await acces.estAdministrateur())) return { error: SUPPRESSION_RESERVEE };
  // La suppression en cascade efface les fiches du dossier administratif et le chemin du logo, pas les fichiers : on les
  // retire d'abord.
  // Un fichier resté (le stockage n'en a supprimé aucun, sans erreur) : la fiche n'est pas supprimée, pour que rien ne reste
  // orphelin en silence ; le geste se refait (les fichiers déjà partis ne manquent pas).
  const documents = await acces.cheminsDocuments(companyId);
  const restesDocuments = documents.length ? (await acces.retirerDocuments(documents)).restes : [];
  const logo = await acces.cheminLogo(companyId);
  const restesLogo = logo ? (await acces.retirerLogo(logo)).restes : [];
  if (restesDocuments.length + restesLogo.length > 0) return { error: FICHIERS_RESTES };
  const { error } = await acces.supprimerFiche(companyId);
  if (error) return { error };
  return { supprimee: true };
}
