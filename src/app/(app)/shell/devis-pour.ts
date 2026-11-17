// Recherche rapide (⌘ K), lot 7a : de quelles entreprises montrer les devis (module pur). Même règle que Chercher
// (recherche_generale p_companies) : avec une entreprise choisie, ses devis seulement ; un sigle tapé (« MS 2026-001 ») restreint
// encore aux entreprises qui portent ces lettres.

/**
 * Les entreprises dont chercher les devis : null pour toutes ; [] pour aucune (le sigle tapé n'est pas celui de l'entreprise
 * choisie). parSigle : les entreprises du sigle tapé (null sans sigle).
 */
export function entreprisesDesDevis(parSigle: readonly string[] | null, choisie: string | null): string[] | null {
  if (!choisie) return parSigle ? [...parSigle] : null;
  if (!parSigle) return [choisie];
  return parSigle.includes(choisie) ? [choisie] : [];
}
