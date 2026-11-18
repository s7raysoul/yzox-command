import { joinFr } from "@/lib/libelles";

// Feuille des entreprises (module pur) : les 4 renseignements de la fiche qui mettent des « [à compléter] » dans les lettres.
// La seule règle des manques : Tri, À valider, la feuille et l'accueil la lisent ; day_counts.companies_sheet_incomplete
// compte les entreprises actives qui ont au moins un manque, sur les mêmes 4 champs.

export type ManqueFiche = "signataire" | "telephone" | "email" | "localite";

const MOTS: Record<ManqueFiche, string> = {
  signataire: "le signataire",
  telephone: "le téléphone",
  email: "l'e-mail",
  localite: "la localité de base",
};

/** Vide au sens de day_counts : nul, chaîne vide ou espaces seuls (trim() de PostgreSQL n'ôte que les espaces ; une
 *  tabulation ou un saut de ligne seuls comptent comme une valeur, en SQL comme ici). */
export function ficheVide(value: string | null | undefined): boolean {
  return (value ?? "").replace(/^ +| +$/g, "") === "";
}

/** Champs de la feuille des entreprises vides (ficheVide), dans cet ordre. */
export function manquesFiche(c: {
  signatory_name: string | null;
  phone: string | null;
  email: string | null;
  base_locality: string | null;
}): ManqueFiche[] {
  const manques: ManqueFiche[] = [];
  if (ficheVide(c.signatory_name)) manques.push("signataire");
  if (ficheVide(c.phone)) manques.push("telephone");
  if (ficheVide(c.email)) manques.push("email");
  if (ficheVide(c.base_locality)) manques.push("localite");
  return manques;
}

/** « le signataire, le téléphone et l'e-mail » (joinFr). */
export function manquesTexte(m: readonly ManqueFiche[]): string {
  return joinFr(m.map((manque) => MOTS[manque]));
}
