// Suppression d'une entreprise (lot 7b), sans dépendre de Next ni de Supabase : l'action serveur (deleteCompany) lui donne ses
// accès, les tests lui en donnent de faux. Réservée aux administrateurs : un membre est refusé avant toute écriture, rien
// n'est retiré (ni documents, ni logo, ni fiche).

export const SUPPRESSION_RESERVEE = "Seul un administrateur peut supprimer une entreprise.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AccesSuppression = {
  /** La personne connectée est-elle administrateur (profil lu côté serveur) ? */
  estAdministrateur(): Promise<boolean>;
  /** Chemins des fichiers du dossier administratif de l'entreprise (dépôt « documents »). */
  cheminsDocuments(companyId: string): Promise<string[]>;
  retirerDocuments(chemins: string[]): Promise<void>;
  /** Chemin du logo (dépôt des logos), ou null. */
  cheminLogo(companyId: string): Promise<string | null>;
  retirerLogo(chemin: string): Promise<void>;
  /** Supprime la fiche (la base efface le reste en cascade) ; rend une erreur en mots si elle refuse. */
  supprimerFiche(companyId: string): Promise<{ error?: string }>;
};

export async function supprimerEntreprise(companyId: string, acces: AccesSuppression): Promise<{ error?: string; supprimee?: true }> {
  if (typeof companyId !== "string" || !UUID.test(companyId)) return { error: "Entreprise introuvable." };
  if (!(await acces.estAdministrateur())) return { error: SUPPRESSION_RESERVEE };
  // La suppression en cascade efface les fiches du dossier administratif et le chemin du logo, pas les fichiers : on les
  // retire d'abord.
  const documents = await acces.cheminsDocuments(companyId);
  if (documents.length) await acces.retirerDocuments(documents);
  const logo = await acces.cheminLogo(companyId);
  if (logo) await acces.retirerLogo(logo);
  const { error } = await acces.supprimerFiche(companyId);
  if (error) return { error };
  return { supprimee: true };
}
