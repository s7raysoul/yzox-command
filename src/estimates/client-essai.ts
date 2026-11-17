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
        // Comme l'API : la liste des fichiers vraiment supprimés (un chemin absent n'y est pas), sans erreur.
        remove: async (ps: string[]) => {
          const partis = ps.filter((p) => p in fichiers);
          partis.forEach((p) => delete fichiers[p]);
          return { data: partis.map((name) => ({ name })), error: null };
        },
      }),
    },
    rpcs: [] as { nom: string; args: Ligne }[],
    // chiffrage_reserver (migration 20261116210000), imitée : refus pour une offre déposée, un délai d'offre passé, un chiffrage
    // en cours depuis moins de 15 minutes (l'heure de l'essai : maintenantEssai) ; sinon « en cours », sans message, nouvelle date.
    // dossier_series_orphelins : les fichiers sous dossier-series/ qu'aucune ligne ne nomme. Les autres : rien.
    rpc: async (nom: string, args: Ligne = {}) => {
      client.rpcs.push({ nom, args });
      if (nom === "chiffrage_reserver") {
        const { p_project: p, p_company: c, p_serie_empreinte: emp = null } = args;
        if ((tables.offer_drafts ?? []).some((d) => d.project_id === p && d.company_id === c && d.kind === "offre" && d.depose_le)) return { data: false, error: null };
        const projet = (tables.projects ?? []).find((x) => x.id === p);
        if (!projet) return { data: null, error: { code: "P0002", message: "introuvable" } };
        if (projet.offer_deadline && Date.parse(projet.offer_deadline as string) <= client.maintenantEssai) return { data: false, error: null };
        // 20261116250000 : l'entreprise a choisi une série : on ne chiffre que celle-là.
        const choix = (tables.dossier_series_choix ?? []).find((x) => x.project_id === p && x.company_id === c);
        const choisie = choix ? (tables.dossier_series ?? []).find((x) => x.id === choix.serie_id) : undefined;
        if (emp !== null && choisie && choisie.empreinte !== emp) return { data: false, error: null };
        const e = (tables.estimates ??= []).find((x) => x.project_id === p && x.company_id === c);
        // 20261116220000 : jugé sur la marque de la réservation (reserve_le), sinon la date d'enregistrement ; source_empreinte
        // n'est plus touchée, la marque porte l'empreinte demandée.
        const depuis = e ? Date.parse(((e.reserve_le as string | null) ?? (e.updated_at as string)) || "") : NaN;
        if (e && e.status === "processing" && client.maintenantEssai - depuis < 15 * 60_000) return { data: false, error: null };
        const marque = tic();
        if (e) Object.assign(e, { status: "processing", error: null, reserve_le: marque, reserve_empreinte: emp, updated_at: marque });
        else tables.estimates.push({ id: `id-${tables.estimates.length + 1}`, project_id: p, company_id: c, status: "processing", error: null, positions: [], source_empreinte: null, reserve_le: marque, reserve_empreinte: emp, updated_at: marque });
        return { data: true, error: null };
      }
      if (nom === "chiffrage_delai") return { data: "00:15:00", error: null };
      // serie_choisir (20261116250000, 260000) : un choix par chantier et par entreprise ; p_serie nul : retiré (toujours
      // permis) ; refus pour une offre déposée (55000), une série d'un autre chantier (P0002), illisible (22023), une entreprise
      // sans offre sur ce chantier (P0002 « offre introuvable »).
      if (nom === "serie_choisir") {
        const { p_project: p, p_company: c, p_serie: serie } = args;
        if ((tables.offer_drafts ?? []).some((d) => d.project_id === p && d.company_id === c && d.kind === "offre" && d.depose_le)) {
          return { data: null, error: { code: "55000", message: "L'offre est déposée : son chiffrage ne se relance plus." } };
        }
        const choix = (tables.dossier_series_choix ??= []);
        tables.dossier_series_choix = choix.filter((x) => !(x.project_id === p && x.company_id === c));
        if (serie === null || serie === undefined) return { data: { project: p, company: c, serie: null, retire: choix.length !== tables.dossier_series_choix.length }, error: null };
        if (!(tables.dossier_series ?? []).some((s) => s.id === serie && s.project_id === p)) {
          tables.dossier_series_choix = choix;
          return { data: null, error: { code: "P0002", message: "série introuvable pour ce chantier" } };
        }
        // 20261116260000 : une série lisible, et une offre de cette entreprise sur ce chantier (le retrait, plus haut, passe toujours).
        if (!(tables.dossier_series ?? []).some((s) => s.id === serie && s.lisible)) {
          tables.dossier_series_choix = choix;
          return { data: null, error: { code: "22023", message: "cette série ne se lit pas : elle ne peut pas être chiffrée" } };
        }
        if (!(tables.offer_drafts ?? []).some((d) => d.project_id === p && d.company_id === c && d.kind === "offre")) {
          tables.dossier_series_choix = choix;
          return { data: null, error: { code: "P0002", message: "offre introuvable pour cette entreprise sur ce chantier" } };
        }
        const le = new Date(client.maintenantEssai).toISOString();
        tables.dossier_series_choix.push({ project_id: p, company_id: c, serie_id: serie, choisie_le: le });
        return { data: { project: p, company: c, serie, choisie_le: le }, error: null };
      }
      if (nom === "dossier_series_orphelins") {
        const nommes = new Set((tables.dossier_series ?? []).map((s) => s.path));
        return { data: Object.keys(fichiers).filter((f) => f.startsWith("dossier-series/") && !nommes.has(f)).map((path) => ({ path, project_id: path.split("/")[1], depose_le: null })), error: null };
      }
      return { data: [], error: null };
    },
    /** L'heure de la base pour l'essai (les dates d'enregistrement sont le 16.11.2026 vers 10 h 00). */
    maintenantEssai: Date.parse("2026-11-16T10:01:00.000Z"),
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
