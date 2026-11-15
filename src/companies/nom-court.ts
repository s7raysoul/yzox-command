// Nom court d'une entreprise (« Chauffage », « Plâtrerie »…), pour les pastilles de la coque et des écrans v4.

const METIERS = [
  "Chauffage",
  "Sanitaire",
  "Ventilation",
  "Plâtrerie",
  "Peinture",
  "Charpente",
  "Couverture",
  "Ferblanterie",
  "Menuiserie",
  "Ébénisterie",
  "Carrelage",
  "Maçonnerie",
  "Électricité",
  "Façades",
  "Isolation",
  "Toiture",
];

const sansAccent = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Le short_name s'il existe, sinon le premier nom de métier trouvé dans le nom, sinon le nom. */
export function nomCourt(c: { name: string; short_name?: string | null }): string {
  const court = c.short_name?.trim();
  if (court) return court;
  const mots = c.name.split(/[\s,]+/).map(sansAccent);
  const metier = METIERS.find((m) => mots.includes(sansAccent(m)));
  return metier ?? c.name.trim();
}
