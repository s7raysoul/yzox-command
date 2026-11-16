// Les mots de l'écran « Voici où iront vos prix » et de l'offre (étape 14) : module pur, testé.

/** Le français d'une liste : « 6 », « 6 et 12 », « 6, 9 et 12 ». */
function liste(n: readonly (string | number)[]): string {
  const t = n.map(String);
  return t.length <= 1 ? (t[0] ?? "") : `${t.slice(0, -1).join(", ")} et ${t[t.length - 1]}`;
}

/**
 * Le bouton du oui quand la feuille a une ligne « Fourniture | Pose » plus bas que l'en-tête (alertesDeuxPrix) : il reprend
 * l'alerte, pour qu'on ne dise pas oui sans l'avoir regardée (« J'ai regardé la ligne 6 : oui, c'est la bonne colonne »).
 */
export function texteOui(lignesAlerte: readonly number[]): string {
  if (lignesAlerte.length === 0) return "Oui, c'est la bonne colonne";
  const l = [...new Set(lignesAlerte)].sort((a, b) => a - b);
  return `J'ai regardé ${l.length > 1 ? "les lignes" : "la ligne"} ${liste(l)} : oui, c'est la bonne colonne`;
}
