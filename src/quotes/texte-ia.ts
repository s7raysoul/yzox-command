// Les unités d'un poste lu par l'IA et le nettoyage de ses textes (module pur, sans le client de l'IA : utilisable aussi par
// l'écran). Repris tels quels par la lecture des plans (read.ts) et la consigne pour tout le devis (consigne.ts).

export const QUOTE_UNITS = ["m2", "m3", "m", "pce", "h", "fft", "kg", "t", "l", "j"] as const;

function clip(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/**
 * Texte de l'IA sans ses restes techniques (« ```Wait``` », accents graves, espaces en trop), coupé à `max` caractères.
 * Appliqué à la réception (note, source, remarques, questions) ; l'affichage nettoie aussi les devis lus avant.
 */
export function nettoyerTexteIA(text: string, max: number) {
  return clip(text.replace(/```[\s\S]*?```/g, " ").replace(/`+/g, ""), max);
}
