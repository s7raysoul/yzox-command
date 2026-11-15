// Placement des lignes d'une liste à décider (module pur) : les lignes relues par la page, avec les lignes décidées restées à leur
// place tant que leur message est là. Une ligne décidée garde sa place et compte dans le plafond ; « toutes » montre chaque ligne
// relue en plus des lignes décidées (une ligne relue n'est jamais cachée derrière une ligne décidée).

export type EnPlaceMinimal<L> = { ligne: L; index: number };

export function placerLignes<L extends { cle: string }, P extends EnPlaceMinimal<L>>(
  lignes: readonly L[],
  places: readonly P[],
  max: number | "toutes",
): { ligne: L; enPlace: P | null }[] {
  const posees = new Set(places.map((p) => p.ligne.cle));
  const restes = lignes.filter((l) => !posees.has(l.cle));
  const plafond = max === "toutes" ? restes.length + places.length : max;
  const resultat: { ligne: L; enPlace: P | null }[] = [];
  let i = 0;
  for (let pos = 0; pos < plafond; pos++) {
    const ici = places.find((p) => p.index === pos);
    if (ici) resultat.push({ ligne: ici.ligne, enPlace: ici });
    else if (i < restes.length) resultat.push({ ligne: restes[i++], enPlace: null });
  }
  // Une ligne décidée posée au-delà du plafond (rare : la liste a raccourci) reste visible au bout.
  for (const p of places) if (!resultat.some((r) => r.enPlace === p)) resultat.push({ ligne: p.ligne, enPlace: p });
  return resultat;
}
