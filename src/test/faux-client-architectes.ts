// Un faux client de la base pour les essais de la recherche des coordonnées (jamais importé par l'application) : des tables en
// mémoire, les filtres simples (eq, is, in, not.is, limit), insert et update notés, et deux fonctions de la base simulées
// (coordonnees_budget : le plafond et le registre ; coordonnees_a_chercher : la file). Aucun appel réseau.

type Ligne = Record<string, unknown>;

export type FauxClient = {
  client: never;
  tables: Record<string, Ligne[]>;
  /** Le plafond du mois (dollars) ; le dépensé est la somme du registre. */
  budget: { usd: number };
  /** Lectures du plafond faites. */
  lecturesDuBudget: () => number;
  /** Refus d'une écriture (table, valeurs) ; null : acceptée. */
  refuser: (table: string, valeurs: Ligne) => { code: string; message: string } | null;
};

export function fauxClient(tables: Record<string, Ligne[]>, { budgetUsd = 5, fileTotal }: { budgetUsd?: number; fileTotal?: number } = {}): FauxClient {
  let lectures = 0;
  const etat: FauxClient = {
    client: undefined as never,
    tables,
    budget: { usd: budgetUsd },
    lecturesDuBudget: () => lectures,
    refuser: () => null,
  };
  tables.architectes_recherches ??= [];
  const client = {
    rpc: async (nom: string, args: Record<string, unknown> = {}) => {
      if (nom === "coordonnees_budget") {
        lectures++;
        const depense = (tables.architectes_recherches ?? []).reduce((s, r) => s + Number(r.cout_usd ?? 0), 0);
        return {
          data: { budget_usd: etat.budget.usd, depense_usd: depense, reste_usd: Math.max(0, etat.budget.usd - depense), recherches: tables.architectes_recherches.length },
          error: null,
        };
      }
      if (nom === "coordonnees_a_chercher") {
        const fiches = (tables.architects ?? [])
          .filter((a) => (a.email == null || a.phone == null) && !a.ne_plus_contacter && a.email_checked_at == null)
          .map((a) => ({ id: a.id, name: a.name, nature: a.nature ?? null, manque: [a.email == null ? "email" : null, a.phone == null ? "telephone" : null].filter(Boolean), rang: "activite", lettres_en_attente: 0 }));
        return { data: { total: fileTotal ?? fiches.length, fiches: fiches.slice(0, Number(args.p_limite ?? 30)) }, error: null };
      }
      throw new Error(`fonction non simulée : ${nom}`);
    },
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      let insertion: Ligne | null = null;
      let limite = Number.POSITIVE_INFINITY;
      const lignes = () => (tables[table] ??= []);
      const vises = () => lignes().filter((l) => filtres.every((f) => f(l))).slice(0, limite);
      const resultat = () => {
        if (insertion) {
          const refus = etat.refuser(table, insertion);
          if (refus) return { data: null, error: refus };
          lignes().push({ id: `r${lignes().length + 1}`, ...insertion });
          return { data: null, error: null };
        }
        if (valeurs) {
          const refus = etat.refuser(table, valeurs);
          if (refus) return { data: null, error: refus };
          const v = vises();
          for (const l of v) Object.assign(l, valeurs);
          return { data: v.map((l) => ({ ...l })), error: null };
        }
        return { data: vises().map((l) => ({ ...l })), error: null };
      };
      const b = {
        select: () => b,
        order: () => b,
        range: () => b,
        limit: (n: number) => ((limite = n), b),
        insert: (v: Ligne) => ((insertion = v), b),
        update: (v: Ligne) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) === v), b),
        is: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        not: (k: string, op: string, v: unknown) => (filtres.push((l) => (op === "is" && v === null ? l[k] != null : true)), b),
        neq: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) !== v), b),
        gt: () => b,
        lt: () => b,
        or: () => b,
        maybeSingle: async () => {
          const r = resultat();
          return { data: r.data?.[0] ?? null, error: r.error };
        },
        then: (ok: (r: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resultat()).then(ok, ko),
      };
      return b;
    },
  };
  etat.client = client as never;
  return etat;
}
