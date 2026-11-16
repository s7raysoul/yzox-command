/** « Retour à … » en bon français : « à le chantier » se dit « au chantier », « à les lettres » se dit « aux lettres ». */
export function retourA(label: string): string {
  const l = label.trim();
  if (/^le\s/i.test(l)) return `Retour au ${l.replace(/^le\s+/i, "")}`;
  if (/^les\s/i.test(l)) return `Retour aux ${l.replace(/^les\s+/i, "")}`;
  return `Retour à ${l}`;
}
