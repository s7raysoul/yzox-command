/** Sans type, « Tout » garde aussi les chantiers créés à partir d'un devis ou de plans. */
export type TypeChantier = "appel_offres" | "enquete" | null;

export function lireTypeChantier(valeur: unknown): TypeChantier {
  return valeur === "appel_offres" || valeur === "enquete" ? valeur : null;
}

/** La note suit les liens, mais ne s'applique qu'à la liste Nouveau. */
export type FiltresChantiers = { type: TypeChantier; note: 3 | 4 | null };

export function lireNoteChantier(valeur: unknown): FiltresChantiers["note"] {
  return valeur === "4" ? 4 : valeur === "3" ? 3 : null;
}

/** Seuls les choix explicites figurent dans l'adresse. */
export function parametresFiltres({ type, note }: Partial<FiltresChantiers>): Record<string, string> {
  const params: Record<string, string> = {};
  if (type) params.type = type;
  if (note) params.note = String(note);
  return params;
}
