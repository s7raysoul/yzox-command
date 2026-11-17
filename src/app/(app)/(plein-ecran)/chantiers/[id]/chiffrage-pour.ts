// « Pour quelle entreprise chiffrer ? » sur la page d'un chantier d'appel d'offres (lot 8, point 5), module pur : les entreprises
// actives pour qui le chantier est gardé d'abord, puis celles que l'analyse dit concernées, puis, si aucune ne l'est, toutes les
// entreprises actives ; sans doublon, dans cet ordre.

export function entreprisesPourLeChiffrage(
  gardees: readonly string[],
  concernees: readonly { id: string; active: boolean }[],
  toutes: readonly { id: string; is_active: boolean }[],
): string[] {
  const actives = new Set(toutes.filter((e) => e.is_active).map((e) => e.id));
  const ids = [...gardees, ...concernees.filter((e) => e.active).map((e) => e.id)].filter((id) => actives.has(id));
  const uniques = [...new Set(ids)];
  return uniques.length > 0 ? uniques : [...actives];
}
