// Typographie française (module pur) : l'espace avant « : ; ? ! » et dans les guillemets devient insécable, pour que la
// ponctuation reste collée au mot d'avant (jamais « : pourquoi ? » en début de ligne, vu à 360 px).

export function insecables(texte: string): string {
  return texte.replace(/ ([:;?!»])/g, " $1").replace(/« /g, "« ");
}
