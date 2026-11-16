// Petits mots de l'écran (module pur).

/** « de Carrelage », « d'Uniform », « d'Essai » : l'élision devant une voyelle ou un h muet (le nom d'une entreprise). */
export function deNom(nom: string): string {
  return /^[aeiouyhàâäéèêëîïôöùûüÿæœ]/i.test(nom.trim()) ? `d'${nom.trim()}` : `de ${nom.trim()}`;
}
