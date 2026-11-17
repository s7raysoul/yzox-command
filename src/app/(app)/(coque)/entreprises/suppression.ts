// Suppression d'une entreprise (lot 7b), sans dépendre de Next ni de Supabase : l'action serveur (deleteCompany) lui donne ses
// accès, les tests lui en donnent de faux. Une seule règle (réunion du lot 4 et du lot 5, 17.11.2026), dans cet ordre :
//   1. les refus d'abord, en clair, avant tout effet : pas administrateur ; un devis signé (en ligne, sur papier) ou noté
//      gagné ; des devis déjà envoyés (la base refuse les mêmes, YZ016 : companies_devis_signe_garde) ;
//   2. la fiche d'abord, le nombre de lignes supprimées vérifié : si la base refuse malgré tout, aucun fichier n'a été touché
//      (le cas à éviter : des fichiers perdus pour une entreprise qui reste) ;
//   3. puis les fichiers (documents, logo), par supprimerDuStockage, résultat lu : un fichier resté est un orphelin sans
//      danger (l'entreprise n'existe plus), journalisé avec son chemin et retiré par le rattrapage du matin
//      (src/companies/fichiers-orphelins.ts) ; le message le dit.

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
  /** L'entreprise a-t-elle un devis signé (en ligne, sur papier) ou noté gagné ? (la preuve d'une signature ne s'efface jamais) */
  aUnDevisSigne(companyId: string): Promise<boolean>;
  /** L'entreprise a-t-elle un devis déjà parti chez un client ? (son journal et ses PDF ne s'effacent pas) */
  aUnDevisEnvoye(companyId: string): Promise<boolean>;
  /** Chemins des fichiers du dossier administratif de l'entreprise (dépôt « documents »). */
  cheminsDocuments(companyId: string): Promise<string[]>;
  /** Retire les fichiers (supprimerDuStockage) ; rend les chemins restés (une liste vide : tout est parti). */
  retirerDocuments(chemins: string[]): Promise<{ restes: string[] }>;
  /** Chemin du logo (dépôt des logos), ou null. */
  cheminLogo(companyId: string): Promise<string | null>;
  retirerLogo(chemin: string): Promise<{ restes: string[] }>;
  /**
   * Supprime la fiche (la base efface le reste en cascade) ; rend une erreur en mots si elle refuse, sinon le nombre de
   * fiches supprimées (0 : rien n'est parti).
   */
  supprimerFiche(companyId: string): Promise<{ error?: string; supprimees?: number }>;
  /** Journal d'un fichier resté après la suppression de la fiche (orphelin) : le geste et le chemin. */
  journal?(message: string, chemins: string[]): void;
};

export type RenduSuppression = { error: string } | { supprimee: true; restes: number };

/** Ce que l'écran dit au patron après la suppression, vrai dans les deux cas. */
export function messageSuppression(restes: number): string {
  if (restes <= 0) return "Entreprise supprimée.";
  return restes === 1 ? "Entreprise supprimée ; 1 fichier sera retiré plus tard." : `Entreprise supprimée ; ${restes} fichiers seront retirés plus tard.`;
}

export async function supprimerEntreprise(companyId: string, acces: AccesSuppression): Promise<RenduSuppression> {
  if (typeof companyId !== "string" || !UUID.test(companyId)) return { error: "Entreprise introuvable." };
  // 1. Les refus, avant tout effet (ni fiche, ni fichier).
  if (!(await acces.estAdministrateur())) return { error: SUPPRESSION_RESERVEE };
  if (await acces.aUnDevisSigne(companyId)) return { error: ENTREPRISE_A_DEVIS_SIGNE };
  if (await acces.aUnDevisEnvoye(companyId)) return { error: ENTREPRISE_A_DEVIS_ENVOYES };
  // Chemins lus avant : la suppression en cascade efface les fiches du dossier administratif et le chemin du logo, pas les
  // fichiers.
  const documents = await acces.cheminsDocuments(companyId);
  const logo = await acces.cheminLogo(companyId);
  // 2. La fiche d'abord, vérifiée : un refus de la base laisse tous les fichiers intacts.
  const { error, supprimees } = await acces.supprimerFiche(companyId);
  if (error) return { error };
  if (!supprimees) return { error: "La suppression a échoué. Réessayez." };
  // 3. Puis les fichiers, résultat lu : ce qui reste est un orphelin, journalisé, retiré par le rattrapage du matin.
  const restes = [
    ...(documents.length ? (await acces.retirerDocuments(documents)).restes : []),
    ...(logo ? (await acces.retirerLogo(logo)).restes : []),
  ];
  if (restes.length > 0) (acces.journal ?? ((m, c) => console.error(m, c)))(`Entreprise ${companyId} supprimée : fichiers restés, retirés par le rattrapage du matin`, restes);
  return { supprimee: true, restes: restes.length };
}
