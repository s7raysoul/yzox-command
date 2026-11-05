import { joinFr } from "@/app/(app)/tri/labels";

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

type FicheSignee = { signatory_name: string | null; phone: string | null; email: string | null; base_locality: string | null; signature: string | null };

/** Un trou de fiche que la feuille remplira : le champ correspondant est encore vide sur la fiche (règle de day_counts). */
export function trouDeFicheVide(champFiche: string | null, c: FicheSignee): boolean {
  switch (champFiche) {
    case "telephone":
      return ficheVide(c.phone);
    case "email":
      return ficheVide(c.email);
    case "localite":
      return ficheVide(c.base_locality);
    case "signataire":
      return ficheVide(c.signatory_name);
    case "signature":
      return ficheVide(c.signatory_name) && ficheVide(c.signature);
    default:
      return false;
  }
}

/**
 * Trous de fiche par entreprise, avec la règle exacte du décompte `fiche` de day_counts : trous de draft_holes dans les lettres
 * qui peuvent encore partir (ni fenêtre fermée, ni message commun : draft_readiness), dont le champ est encore vide sur la
 * fiche ; lettres = brouillons distincts. La somme des trous vaut day_counts.profile_holes, celle des lettres
 * profile_holes_drafts (un brouillon n'a qu'une entreprise). Une entreprise sans trou de fiche est absente.
 */
export function trousDeFiche(
  holes: readonly { draft_id: string; company_id: string; champ_fiche: string | null }[],
  rows: ReadonlyMap<string, { window_closed_on: string | null; common_message: boolean }>,
  companies: ReadonlyMap<string, FicheSignee>,
): Map<string, { trous: number; lettres: number }> {
  const parEntreprise = new Map<string, { trous: number; brouillons: Set<string> }>();
  for (const h of holes) {
    const row = rows.get(h.draft_id);
    const company = companies.get(h.company_id);
    if (!row || !company || row.window_closed_on || row.common_message || !trouDeFicheVide(h.champ_fiche, company)) continue;
    const compte = parEntreprise.get(h.company_id) ?? { trous: 0, brouillons: new Set<string>() };
    compte.trous += 1;
    compte.brouillons.add(h.draft_id);
    parEntreprise.set(h.company_id, compte);
  }
  return new Map([...parEntreprise].map(([id, { trous, brouillons }]) => [id, { trous, lettres: brouillons.size }]));
}
