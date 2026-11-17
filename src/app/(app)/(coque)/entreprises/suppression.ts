// Suppression d'une entreprise (lot 7b), sans dépendre de Next ni de Supabase : l'action serveur (deleteCompany) lui donne ses
// accès, les tests lui en donnent de faux. Réservée aux administrateurs : un membre est refusé avant toute écriture, rien
// n'est retiré (ni documents, ni logo, ni fiche).

export const SUPPRESSION_RESERVEE = "Seul un administrateur peut supprimer une entreprise.";

/** Refus d'une entreprise qui a un devis signé (la base dit la même chose, YZ016, même à un administrateur). */
export const ENTREPRISE_A_DEVIS_SIGNE = "Cette entreprise a un devis signé : elle ne peut pas être supprimée.";

/** Refus d'une entreprise qui a des devis déjà envoyés (décision du patron du 17.11.2026 ; la base aussi, YZ016). */
export const ENTREPRISE_A_DEVIS_ENVOYES = "Cette entreprise a des devis déjà envoyés à des clients : elle ne peut pas être supprimée.";

/** Le refus de la base (YZ016) arrivé entre la lecture et la suppression : signé ou envoyé entre-temps. */
export const ENTREPRISE_A_DEVIS_SIGNE_OU_ENVOYE = "Cette entreprise a un devis signé ou déjà envoyé : elle ne peut pas être supprimée.";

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
  /** L'entreprise a-t-elle un devis signé ? (la preuve d'une signature ne s'efface jamais) */
  aUnDevisSigne(companyId: string): Promise<boolean>;
  /** L'entreprise a-t-elle un devis déjà parti chez un client ? (son journal et ses PDF ne s'effacent pas) */
  aUnDevisEnvoye(companyId: string): Promise<boolean>;
  /**
   * Supprime la fiche (la base efface le reste en cascade) ; rend une erreur en mots si elle refuse, sinon le nombre de
   * fiches supprimées (0 : rien n'est parti).
   */
  supprimerFiche(companyId: string): Promise<{ error?: string; supprimees?: number }>;
};

export async function supprimerEntreprise(companyId: string, acces: AccesSuppression): Promise<{ error?: string; supprimee?: true }> {
  if (typeof companyId !== "string" || !UUID.test(companyId)) return { error: "Entreprise introuvable." };
  if (!(await acces.estAdministrateur())) return { error: SUPPRESSION_RESERVEE };
  // Un devis signé : refusé en clair avant de toucher à quoi que ce soit (ni fichiers, ni fiche).
  if (await acces.aUnDevisSigne(companyId)) return { error: ENTREPRISE_A_DEVIS_SIGNE };
  // Un devis déjà envoyé : refusé de même, avant les fichiers.
  if (await acces.aUnDevisEnvoye(companyId)) return { error: ENTREPRISE_A_DEVIS_ENVOYES };
  // Chemins lus avant : la suppression en cascade efface les fiches du dossier administratif et le chemin du logo, pas les
  // fichiers. Les fichiers ne sont retirés qu'une fois la fiche vraiment partie : un refus de la base les laisse intacts.
  const documents = await acces.cheminsDocuments(companyId);
  const logo = await acces.cheminLogo(companyId);
  const { error, supprimees } = await acces.supprimerFiche(companyId);
  if (error) return { error };
  if (!supprimees) return { error: "La suppression a échoué. Réessayez." };
  if (documents.length) await acces.retirerDocuments(documents);
  if (logo) await acces.retirerLogo(logo);
  return { supprimee: true };
}
