// Texte venu de l'extérieur (avis officiels, saisies) inséré dans du HTML : contenu d'une balise ou valeur d'attribut.
export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
