// Un faux client Supabase pour les tests de comportement des gestes de la lettre et de l'offre (jamais importé par
// l'application) : des tables en mémoire, les filtres utilisés (eq, neq, is, in, not, or, lte), les comptes (count, head), les
// écritures (update, insert, delete) qui rendent les lignes touchées, un journal des écritures et des appels rpc. Aucune base.

type Ligne = Record<string, unknown>;
type Filtre = (l: Ligne) => boolean;

/** Une condition PostgREST simple : « col.op.val » (is, eq, neq, in, not.is, not.in, gt, lt). */
function condition(expr: string): Filtre {
  const [col, ...reste] = expr.split(".");
  const negation = reste[0] === "not";
  const [op, ...v] = negation ? reste.slice(1) : reste;
  const val = v.join(".");
  const brut: Filtre = (l) => {
    const x = l[col];
    if (op === "is") return val === "null" ? x == null : String(x) === val;
    if (op === "eq") return String(x) === val;
    if (op === "neq") return x != null && String(x) !== val;
    if (op === "in") return x != null && val.replace(/[()]/g, "").split(",").includes(String(x));
    if (op === "gt") return x != null && String(x) > val;
    if (op === "lt") return x != null && String(x) < val;
    throw new Error(`condition inconnue : ${expr}`);
  };
  // En SQL, « not in » d'une valeur nulle n'est pas vrai.
  return negation ? (l) => (op === "is" ? !brut(l) : l[col] != null && !brut(l)) : brut;
}

/** La valeur d'une colonne, ou d'un champ JSON lu en texte (« payload->>projectId »), comme PostgREST la compare. */
function champ(l: Ligne, k: string): unknown {
  // Une ligne d'essai qui porte la clé telle quelle (« "payload->>projectId": … ») : prise comme elle est.
  if (k in l) return l[k];
  const i = k.indexOf("->>");
  if (i < 0) {
    // « payload->notes_par » : le champ JSON tel quel (nul s'il manque).
    const j = k.indexOf("->");
    if (j < 0) return l[k];
    return (l[k.slice(0, j)] as Record<string, unknown> | null | undefined)?.[k.slice(j + 2)] ?? null;
  }
  const v = (l[k.slice(0, i)] as Record<string, unknown> | null | undefined)?.[k.slice(i + 3)];
  return v === undefined || v === null ? null : String(v);
}

export function clientLot(
  tables: Record<string, Ligne[]>,
  options: {
    rpc?: (nom: string, args: Ligne) => { data: unknown; error: unknown };
    /** Un déclencheur de la base, après une modification (ses lignes touchées) : les tests l'imitent. */
    apresModification?: (table: string, valeurs: Ligne, touchees: Ligne[], tables: Record<string, Ligne[]>) => void;
    /** Un déclencheur avant insertion : false, la ligne est jetée sans erreur (comme un « return null » de la base). */
    avantInsertion?: (table: string, ligne: Ligne, tables: Record<string, Ligne[]>) => boolean;
  } = {},
) {
  const ecritures: { table: string; quoi: "update" | "insert" | "delete"; valeurs?: Ligne; n: number }[] = [];
  const rpcs: { nom: string; args: Ligne }[] = [];
  const client = {
    ecritures,
    rpcs,
    tables,
    rpc: async (nom: string, args: Ligne = {}) => {
      rpcs.push({ nom, args });
      return options.rpc ? options.rpc(nom, args) : { data: null, error: null };
    },
    from(table: string) {
      const filtres: Filtre[] = [];
      let mode: "lire" | "update" | "insert" | "delete" = "lire";
      let conflit: string[] | null = null;
      let debut = 0;
      let valeurs: Ligne | Ligne[] | null = null;
      let compte = false;
      let tete = false;
      let max = Infinity;
      const lignes = () => (tables[table] ??= []);
      const vises = () => lignes().filter((l) => filtres.every((f) => f(l)));
      const executer = () => {
        if (mode === "insert") {
          const nouvelles = (Array.isArray(valeurs) ? valeurs : [valeurs!])
            // upsert ignoreDuplicates : une ligne déjà là (même clé) n'est pas écrite.
            .filter((v) => !conflit || !lignes().some((l) => conflit!.every((k) => l[k] === v[k])))
            .filter((v) => options.avantInsertion?.(table, v, tables) ?? true)
            .map((v) => ({ id: `${table}-${lignes().length + 1}`, ...v }));
          lignes().push(...nouvelles);
          ecritures.push({ table, quoi: "insert", n: nouvelles.length });
          return { data: nouvelles.map((l) => ({ ...l })), error: null, count: nouvelles.length };
        }
        const v = vises().slice(debut, max === Infinity ? undefined : debut + max);
        if (mode === "update") {
          for (const l of v) Object.assign(l, valeurs);
          ecritures.push({ table, quoi: "update", valeurs: valeurs as Ligne, n: v.length });
          if (v.length) options.apresModification?.(table, valeurs as Ligne, v, tables);
        }
        if (mode === "delete") {
          tables[table] = lignes().filter((l) => !v.includes(l));
          ecritures.push({ table, quoi: "delete", n: v.length });
        }
        return { data: tete ? null : v.map((l) => ({ ...l })), error: null, count: compte ? v.length : null };
      };
      const b = {
        select: (_c?: string, o?: { count?: string; head?: boolean }) => ((compte = Boolean(o?.count)), (tete = Boolean(o?.head)), b),
        update: (v: Ligne) => ((mode = "update"), (valeurs = v), b),
        insert: (v: Ligne | Ligne[]) => ((mode = "insert"), (valeurs = v), b),
        upsert: (v: Ligne | Ligne[], o?: { onConflict?: string; ignoreDuplicates?: boolean }) => ((mode = "insert"), (valeurs = v), (conflit = o?.onConflict ? o.onConflict.split(",") : null), b),
        delete: () => ((mode = "delete"), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => champ(l, k) === v), b),
        neq: (k: string, v: unknown) => (filtres.push((l) => champ(l, k) !== v), b),
        is: (k: string, v: unknown) => (filtres.push((l) => (champ(l, k) ?? null) === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(champ(l, k))), b),
        contains: (k: string, v: unknown[]) => (filtres.push((l) => v.every((x) => (l[k] as unknown[] | undefined)?.includes(x))), b),
        lte: (k: string, v: unknown) => (filtres.push((l) => l[k] != null && String(l[k]) <= String(v)), b),
        lt: (k: string, v: unknown) => (filtres.push((l) => l[k] != null && String(l[k]) < String(v)), b),
        gt: (k: string, v: unknown) => (filtres.push((l) => champ(l, k) != null && String(champ(l, k)) > String(v)), b),
        range: (a: number, z: number) => ((debut = a), (max = z - a + 1), b),
        gte: (k: string, v: unknown) => (filtres.push((l) => champ(l, k) != null && String(champ(l, k)) >= String(v)), b),
        not: (k: string, op: string, v: unknown) => (filtres.push(condition(`${k}.not.${op}.${String(v)}`)), b),
        or: (expr: string) => {
          const conds = expr.split(/,(?![^(]*\))/).map(condition);
          filtres.push((l) => conds.some((c) => c(l)));
          return b;
        },
        order: () => b,
        limit: (n: number) => ((max = n), b),
        maybeSingle: async () => {
          const r = executer();
          return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : null, error: null };
        },
        single: async () => {
          const r = executer();
          return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : null, error: null };
        },
        then: (resoudre: (x: unknown) => unknown) => Promise.resolve(executer()).then(resoudre),
      };
      return b;
    },
  };
  return client;
}
