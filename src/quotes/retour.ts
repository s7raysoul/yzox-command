// Où mener l'équipe après la suppression d'un devis (module pur) : une adresse de l'application, jamais un autre site ni une
// page du client (/devis…), sinon null.

export function retourApresSuppression(retour: unknown): string | null {
  if (typeof retour !== "string" || retour.length > 300) return null;
  if (!/^\/(?![/\\])[^\s]*$/.test(retour)) return null;
  if (/^\/devis(\/|$|\?)/i.test(retour)) return null;
  return retour;
}
