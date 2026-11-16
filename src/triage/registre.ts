// Le registre des visas du jour (onglets « Écartés » et « Plus tard » de /projets), lu par tri_visas_du_jour (migration
// 20261115220000) : restants, exactement ce que « Annuler la liasse » défait (même après un retrait) ; chantiers, leurs
// identifiants ; concernes, avec une entreprise, ceux qui la concernent ; nouveau_chemin, visa de la v4.0. Module pur.

export type VisaLu = {
  liasse: string;
  regle: string;
  n: number;
  restants: number;
  chantiers: string[];
  concernes: number | null;
  nouveau_chemin: boolean;
  decided_at: string;
  decided_by: string | null;
};

/** Lit une réponse de tri_visas_du_jour ; une ligne abîmée est laissée. */
export function lireVisas(data: unknown): VisaLu[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((brut) => {
    const v = (brut ?? {}) as Record<string, unknown>;
    if (typeof v.liasse !== "string" || typeof v.regle !== "string" || typeof v.decided_at !== "string") return [];
    return [
      {
        liasse: v.liasse,
        regle: v.regle,
        n: Number(v.n) || 0,
        restants: Number(v.restants) || 0,
        chantiers: Array.isArray(v.chantiers) ? (v.chantiers as unknown[]).flatMap((x) => (typeof x === "string" ? [x] : [])) : [],
        concernes: typeof v.concernes === "number" ? v.concernes : null,
        nouveau_chemin: v.nouveau_chemin === true,
        decided_at: v.decided_at,
        decided_by: typeof v.decided_by === "string" ? v.decided_by : null,
      },
    ];
  });
}

/**
 * Les panneaux du registre pour un onglet (sa règle) : les visas qui ont encore des chantiers (restants), et, avec une
 * entreprise, qui en ont qui la concernent (« Annuler la liasse » sous « 0 de ses N chantiers » annulerait ceux des autres).
 */
export function panneauxDuRegistre(visas: readonly VisaLu[], regle: string, avecEntreprise: boolean): VisaLu[] {
  return visas.filter((v) => v.regle === regle && v.restants > 0 && (!avecEntreprise || (v.concernes ?? 0) > 0));
}

/** Le visa d'un chantier de la liste (le premier qui le compte), ou null. */
export function visaDuChantier(visas: readonly VisaLu[], projectId: string): string | null {
  return visas.find((v) => v.chantiers.includes(projectId))?.liasse ?? null;
}
