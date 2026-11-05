/** Sigle de l'entreprise devant le n° du devis : « MS 2026-002 » (espace insécable). */
export function sigleDevis(letters: string, number: string): string {
  const sigle = letters.trim();
  const numero = number.trim();
  return sigle ? `${sigle} ${numero}` : numero;
}
