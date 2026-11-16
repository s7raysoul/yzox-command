import { manquesCarte, type FicheCarte } from "@/companies/carte";

// « Compléter la fiche » (liens des lettres et offres et de la liste des chantiers) : au moment du clic, mener là où ce qui
// manque se saisit vraiment. La raison sociale, l'adresse, le téléphone, l'e-mail et qui signe sont sur la carte de
// l'entreprise ; le reste (IDE, assurance, effectif…) dans le bloc « Renseignements administratifs » de sa page. Module pur.

/** L'adresse à ouvrir : la carte s'il lui manque quelque chose, sinon le bloc administratif ; sans fiche lue, la page. */
export function ouCompleter(companyId: string, fiche: FicheCarte | null): string {
  if (!fiche) return `/entreprises/${companyId}`;
  return manquesCarte(fiche).length > 0 ? `/carte-entreprise/${companyId}` : `/entreprises/${companyId}#administratif`;
}
