// Un faux client Supabase pour les tests du chiffrage (jamais importé par l'application) : des tables en mémoire, la date
// d'enregistrement (updated_at) reposée à chaque écriture comme le fait la base, une ligne unique par chantier et entreprise
// pour estimates (23505), et un stockage en mémoire. Aucune base, aucun réseau.

type Ligne = Record<string, unknown>;

export function clientEssai(tables: Record<string, Ligne[]>, fichiers: Record<string, Uint8Array> = {}) {
  let horloge = 0;
  const tic = () => `2026-11-16T10:00:${String(++horloge).padStart(2, "0")}.000000+00:00`;
  const ecritures: { table: string; valeurs: Ligne }[] = [];
  const champ = (l: Ligne, k: string) => {
    const m = /^(\w+)->>(\w+)$/.exec(k);
    return m ? (l[m[1]] as Ligne | null)?.[m[2]] : l[k];
  };
  const client = {
    ecritures,
    fichiers,
    storage: {
      from: () => ({
        download: async (p: string) => (fichiers[p] ? { data: new Blob([fichiers[p] as BlobPart]), error: null } : { data: null, error: { message: "absent" } }),
        upload: async (p: string, d: Uint8Array) => ((fichiers[p] = d), { error: null }),
        remove: async (ps: string[]) => (ps.forEach((p) => delete fichiers[p]), { error: null }),
      }),
    },
    rpc: async () => ({ data: [], error: null }),
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let mode: "lire" | "modifier" | "inserer" | "supprimer" = "lire";
      let valeurs: Ligne | null = null;
      let tete = false;
      const lignes = () => (tables[table] ??= []);
      const vises = () => lignes().filter((l) => filtres.every((f) => f(l)));
      const executer = (): { data: unknown; error: { code: string; message: string } | null; count?: number } => {
        if (mode === "inserer") {
          const v = valeurs!;
          if (table === "estimates" && lignes().some((l) => l.project_id === v.project_id && l.company_id === v.company_id)) {
            return { data: null, error: { code: "23505", message: "duplicate" } };
          }
          const nouvelle = { id: `id-${lignes().length + 1}`, updated_at: tic(), ...v };
          lignes().push(nouvelle);
          ecritures.push({ table, valeurs: v });
          return { data: [{ ...nouvelle }], error: null };
        }
        const v = vises();
        if (mode === "modifier") {
          for (const l of v) {
            Object.assign(l, valeurs, { updated_at: tic() });
            ecritures.push({ table, valeurs: valeurs! });
          }
        }
        if (mode === "supprimer") tables[table] = lignes().filter((l) => !v.includes(l));
        return { data: tete ? null : v.map((l) => ({ ...l })), error: null, count: v.length };
      };
      const b = {
        select: (_c?: string, o?: { head?: boolean }) => ((tete = o?.head === true), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => champ(l, k) === v), b),
        neq: (k: string, v: unknown) => (filtres.push((l) => champ(l, k) !== v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(champ(l, k))), b),
        is: (k: string, v: unknown) => (filtres.push((l) => (champ(l, k) ?? null) === v), b),
        order: () => b,
        limit: () => b,
        range: () => b,
        update: (v: Ligne) => ((mode = "modifier"), (valeurs = v), b),
        insert: (v: Ligne) => ((mode = "inserer"), (valeurs = v), b),
        delete: () => ((mode = "supprimer"), b),
        maybeSingle: async () => {
          const r = executer();
          return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error };
        },
        single: async () => {
          const r = executer();
          return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : null, error: r.error };
        },
        then: (resoudre: (x: unknown) => unknown) => Promise.resolve(executer()).then(resoudre),
      };
      return b;
    },
  };
  return client;
}
