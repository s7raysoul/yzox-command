// Petits mots de l'écran (module pur).

/** Le nom commence-t-il par une voyelle ou un h muet (l'élision : « d'Uniform », « qu'Essai ») ? Le seul endroit qui en juge. */
export function elide(nom: string): boolean {
  return /^[aeiouyhàâäéèêëîïôöùûüÿæœ]/i.test(nom.trim());
}

/** « de Carrelage », « d'Uniform », « d'Essai » : l'élision devant une voyelle ou un h muet (le nom d'une entreprise). */
export function deNom(nom: string): string {
  return elide(nom) ? `d'${nom.trim()}` : `de ${nom.trim()}`;
}

/** « que Carrelage », « qu'Essai Ergonome » (étape 9, N18). */
export function queNom(nom: string): string {
  return elide(nom) ? `qu'${nom.trim()}` : `que ${nom.trim()}`;
}

/** « de » ou « d' » devant un nom (pour un nom mis en gras à part : « Lettre d'<b>Uniform</b> »). */
export function prepositionDe(nom: string): string {
  return deNom(nom).startsWith("d'") ? "d'" : "de ";
}

/** « L'offre de MS Charpente est en cours de rédaction. », « La lettre d'Uniform est en cours de rédaction. » (lot 4). */
export function phraseEnRedaction(offre: boolean, nom: string): string {
  return `${offre ? "L'offre" : "La lettre"} ${deNom(nom)} est en cours de rédaction.`;
}
