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

/** L'article devant un libellé de la carte d'une entreprise (« le téléphone », « l'e-mail », « la raison sociale »). */
const FEMININS = new Set(["raison sociale", "localité", "fonction du signataire", "signature"]);
function avecArticle(libelle: string): string {
  if (libelle === "activités") return "les activités";
  if (elide(libelle)) return `l'${libelle}`;
  return `${FEMININS.has(libelle) ? "la" : "le"} ${libelle}`;
}

/**
 * Ce qui manque à la lettre et vient de la carte de l'entreprise, en une phrase qu'un patron comprend (contrôle d'ensemble,
 * G5) : « Il manque le téléphone et l'e-mail de Plâtrerie. » (et non « 2 passages viennent de Plâtrerie (téléphone) »).
 */
export function ilManqueDeLaCarte(libelles: readonly string[], nom: string): string {
  const uniques = [...new Set(libelles.map((l) => l.trim()).filter(Boolean))].map(avecArticle);
  const liste = uniques.length <= 1 ? (uniques[0] ?? "des informations") : `${uniques.slice(0, -1).join(", ")} et ${uniques.at(-1)}`;
  return `Il manque ${liste} ${deNom(nom)}.`;
}

/** « L'offre de MS Charpente est en cours de rédaction. », « La lettre d'Uniform est en cours de rédaction. » (lot 4). */
export function phraseEnRedaction(offre: boolean, nom: string): string {
  return `${offre ? "L'offre" : "La lettre"} ${deNom(nom)} est en cours de rédaction.`;
}
