import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { previewMatches, type CompanyForMatch } from "./apercu";
import type { Analysis } from "./prompt";
import { relire, restaurer, type Db, type Deps, type Sauvegarde } from "./relecture";
import { ANALYSIS_COLUMNS } from "./validation";

// Relecture et remise de bout en bout, sur une base factice en mémoire (aucune vraie base, aucun appel à l'IA) : les
// refus arrêtent avant toute écriture, les écritures sont conditionnelles, la remise rend les lignes à l'identique.

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

/** Sous-ensemble du client Supabase dont se servent relire et restaurer. */
function fakeDb(tables: Tables, opts: { view?: (t: Tables) => Row[]; failUpdate?: boolean } = {}) {
  const sameValue = (col: string, a: unknown, b: unknown) =>
    col.endsWith("_at") && typeof a === "string" && typeof b === "string" ? Date.parse(a) === Date.parse(b) : String(a) === String(b);
  const view = (t: Tables): Row[] =>
    opts.view
      ? opts.view(t)
      : t.project_analyses.flatMap((a) => {
          const p = t.projects.find((x) => x.id === a.project_id)!;
          return previewMatches(p as never, a as never, t.companies as never).map((m) => ({ project_id: a.project_id, ...m }));
        });
  class Q {
    private filters: ((r: Row) => boolean)[] = [];
    private mode: "many" | "maybe" | "single" = "many";
    constructor(
      private table: string,
      private op: "select" | "update" | "insert" | "upsert" | "delete",
      private payload?: Row,
    ) {}
    select() {
      return this;
    }
    in(col: string, values: unknown[]) {
      this.filters.push((r) => values.map(String).includes(String(r[col])));
      return this;
    }
    eq(col: string, value: unknown) {
      this.filters.push((r) => sameValue(col, r[col], value));
      return this;
    }
    maybeSingle() {
      this.mode = "maybe";
      return this;
    }
    single() {
      this.mode = "single";
      return this;
    }
    private run(): { data: unknown; error: { message: string } | null } {
      // Comme la vraie base : une colonne inconnue ou calculée est refusée. Plus strict qu'elle : un trades qui n'est pas
      // un tableau est refusé aussi (la vraie base l'accepte, puis la vue project_matches plante pour tout le monde).
      if (this.table === "project_analyses" && this.payload) {
        const bad = Object.keys(this.payload).filter((k) => !(ANALYSIS_COLUMNS as readonly string[]).includes(k));
        if (bad.length) return { data: null, error: { message: `colonne inconnue ${bad.join(", ")}` } };
        if ("trades" in this.payload && !Array.isArray(this.payload.trades)) {
          return { data: null, error: { message: "cannot extract elements from an object" } };
        }
      }
      const rows = this.table === "project_matches" ? view(tables) : (tables[this.table] ??= []);
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      let out: Row[] = hit;
      if (this.op === "update") {
        if (opts.failUpdate) return { data: null, error: { message: "panne simulée" } };
        for (const r of hit) Object.assign(r, structuredClone(this.payload));
      } else if (this.op === "insert") {
        if (rows.some((r) => r.project_id === this.payload!.project_id)) return { data: null, error: { message: "doublon" } };
        rows.push(structuredClone(this.payload!));
        out = [this.payload!];
      } else if (this.op === "upsert") {
        const i = rows.findIndex((r) => r.project_id === this.payload!.project_id);
        if (i >= 0) rows[i] = structuredClone(this.payload!);
        else rows.push(structuredClone(this.payload!));
        out = [this.payload!];
      } else if (this.op === "delete") {
        tables[this.table] = rows.filter((r) => !hit.includes(r));
      }
      const data = structuredClone(out);
      if (this.mode === "many") return { data, error: null };
      if (data.length > 1) return { data: null, error: { message: "plusieurs lignes" } };
      if (this.mode === "single" && data.length === 0) return { data: null, error: { message: "aucune ligne" } };
      return { data: data[0] ?? null, error: null };
    }
    then<T>(resolve: (v: { data: unknown; error: { message: string } | null }) => T) {
      return Promise.resolve(this.run()).then(resolve);
    }
  }
  return {
    from: (table: string) => ({
      select: () => new Q(table, "select"),
      update: (v: Row) => new Q(table, "update", v),
      insert: (v: Row) => new Q(table, "insert", v),
      upsert: (v: Row) => new Q(table, "upsert", v),
      delete: () => new Q(table, "delete"),
    }),
  } as unknown as Db;
}

const P = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const company = (id: string, short_name: string, cfc_codes: string[]): CompanyForMatch => ({
  id,
  name: short_name,
  short_name,
  is_active: true,
  cfc_codes,
  cantons: ["VD", "GE"],
  project_sizes: ["petit", "moyen", "grand"],
  wants_public_tenders: true,
  radius_km: null,
  base_east: null,
  base_north: null,
});
const FICHES_A_JOUR = [
  company("c-pla", "Plâtrerie", ["271", "285", "227", "283.1", "283.2", "283.3", "283.5", "225.4"]),
  company("c-cha", "Charpente", ["214", "224", "283.4"]),
  company("c-uni", "Menuiserie", ["273", "258"]),
  company("c-car", "Carrelage", ["281.6", "282.4", "281.4", "282.2"]),
];
const t = (cfc: string, confidence = "haute", reason = "r") => ({ cfc, confidence, reason });

function setup(companies = FICHES_A_JOUR) {
  const projects = [1, 2].map((n) => ({
    id: P(n),
    source: "simap",
    source_ref: `ref-${n}`,
    kind: n === 1 ? "appel_offres" : "enquete",
    canton: "VD",
    commune: n === 1 ? "Pully" : "Rolle",
    title: n === 1 ? "Lot 31 Faux-plafonds en bois" : "Construction de deux villas",
    nature: null,
    description: null,
    contracting_authority: null,
    raw: null,
    lv95_east: null,
    lv95_north: null,
    lat: null,
  }));
  const analyses = [
    { project_id: P(1), summary: "Faux-plafonds", work_type: "renovation", size: "grand", is_relevant_work: true, trades: [t("273"), t("271", "faible")], model: "claude-haiku-5-5", input_tokens: 10, output_tokens: 5, error: null, analyzed_at: "2026-11-06T10:00:00.123456+00:00", cle_resume: "x" },
    { project_id: P(2), summary: "Deux villas", work_type: "construction_neuve", size: "moyen", is_relevant_work: true, trades: [t("25"), t("281", "moyenne")], model: "claude-haiku-5-5", input_tokens: 10, output_tokens: 5, error: null, analyzed_at: "2026-11-07T10:00:00.5+00:00", cle_resume: "y" },
  ];
  const tables: Tables = {
    projects,
    project_analyses: analyses,
    companies: structuredClone(companies),
    offer_drafts: [{ project_id: P(1), company_id: "c-uni", kind: "offre", status: "brouillon" }],
    project_contacts: [],
    project_company_triage: [],
  };
  return { tables, original: structuredClone(analyses) };
}

const REPONSES: Record<string, Analysis> = {
  [P(1)]: { summary: "Faux-plafonds bois", work_type: "renovation", size: "grand", is_relevant_work: true, trades: [{ cfc: "283.4", confidence: "haute", reason: "lot 283.4" }] },
  [P(2)]: {
    summary: "Deux villas neuves",
    work_type: "construction_neuve",
    size: "moyen",
    is_relevant_work: true,
    trades: [
      { cfc: "25", confidence: "haute", reason: "sanitaire" },
      { cfc: "281.6", confidence: "moyenne", reason: "logements neufs" },
      { cfc: "282.4", confidence: "moyenne", reason: "logements neufs" },
    ],
  },
};
function analyzer(calls: string[], during?: (id: string) => void): Deps["analyze"] {
  return async (p) => {
    calls.push(p.id);
    during?.(p.id);
    return { analysis: structuredClone(REPONSES[p.id]), usage: { input: 1, cacheWrite: 0, cacheRead: 0, output: 1 }, model: "claude-haiku-5-5" } as never;
  };
}

const oui = async () => true;
const non = async () => false;
const dossiers: string[] = [];
const dossier = () => {
  const d = mkdtempSync(join(tmpdir(), "relecture-test-"));
  dossiers.push(d);
  return d;
};
after(() => dossiers.forEach((d) => rmSync(d, { recursive: true, force: true })));
const strip = (rows: Row[]) => rows.map(({ cle_resume: _c, ...r }) => (void _c, r));

async function run(tables: Tables, extra: Partial<Parameters<typeof relire>[0]> = {}, dbOpts: Parameters<typeof fakeDb>[1] = {}) {
  const logs: string[] = [];
  const calls: string[] = [];
  const dir = dossier();
  const code = await relire({
    ids: [P(1), P(2)],
    ecrire: true,
    sauvegardeDir: dir,
    repoRoot: process.cwd(),
    ajouter: null,
    confirmer: oui,
    log: (m) => logs.push(m),
    deps: { db: fakeDb(tables, dbOpts), analyze: analyzer(calls) },
    ...extra,
  });
  return { code, logs: logs.join("\n"), calls, dir };
}

test("relecture complète : écrit, la vue retrouve la prévision, la remise rend les lignes à l'identique", async () => {
  const { tables, original } = setup();
  const r = await run(tables);
  assert.equal(r.code, 0, r.logs);
  assert.match(r.logs, /Base lue : 127\.0\.0\.1:54321/);
  assert.match(r.logs, /le bouton « Préparer les brouillons » d'« À valider » peut en préparer/);
  assert.match(r.logs, /⚠ Menuiserie a déjà sur ce chantier : une offre \(brouillon\)/);
  assert.match(r.logs, /La vue retrouve exactement la prévision/);
  assert.deepEqual(tables.project_analyses.find((a) => a.project_id === P(1))!.trades, REPONSES[P(1)].trades);
  const [fichier] = readdirSync(r.dir);
  const logs: string[] = [];
  const code = await restaurer({ repoRoot: process.cwd(), path: join(r.dir, fichier), confirmer: oui, log: (m) => logs.push(m), deps: { db: fakeDb(tables) } });
  assert.equal(code, 0, logs.join("\n"));
  assert.deepEqual(strip(tables.project_analyses), strip(original));
  assert.match(logs.join("\n"), /Bilan : 2 remise\(s\), 0 déjà comme avant, 0 laissée\(s\) telle\(s\) quelle\(s\), 0 refusée\(s\)/);
});

test("mode ajout : seuls les métiers changent, à l'octet près pour le reste ; la remise les rend", async () => {
  const { tables, original } = setup();
  const r = await run(tables, { ajouter: ["281.6", "282.4"] });
  assert.equal(r.code, 0, r.logs);
  const p2 = tables.project_analyses.find((a) => a.project_id === P(2))!;
  const o2 = original.find((a) => a.project_id === P(2))!;
  assert.deepEqual({ ...p2, trades: null }, { ...o2, trades: null }, "rien d'autre ne bouge");
  assert.deepEqual((p2.trades as { cfc: string }[]).map((x) => x.cfc), ["25", "281", "281.6", "282.4"]);
  assert.equal((p2.trades as { reason: string }[])[2].reason, "logements neufs", "raison de l'IA, sans mention « relecture »");
  assert.doesNotMatch(JSON.stringify(p2.trades), /relecture du/);
  assert.deepEqual(tables.project_analyses.find((a) => a.project_id === P(1)), original[0], "rien à ajouter : pas touché");
  const [fichier] = readdirSync(r.dir);
  assert.equal(await restaurer({ repoRoot: process.cwd(), path: join(r.dir, fichier), confirmer: oui, log: () => {}, deps: { db: fakeDb(tables) } }), 0);
  assert.deepEqual(tables.project_analyses, original);
});

test("refus avant toute écriture : pas confirmé, fiches pas à jour, sauvegarde dans le dépôt, désaccord avec la vue", async () => {
  const cas: [string, Partial<Parameters<typeof relire>[0]>, Parameters<typeof fakeDb>[1], RegExp, Analysis[] | null][] = [
    ["pas confirmé", { confirmer: non }, {}, /Pas confirmé/, null],
    ["sauvegarde dans le dépôt", { sauvegardeDir: join(process.cwd(), "sauvegardes") }, {}, /hors du dépôt/, null],
    ["désaccord avec la vue", {}, { view: () => [] }, /Rien n'est écrit tant que l'aperçu et la vue ne s'accordent pas/, null],
  ];
  for (const [nom, extra, dbOpts, message] of cas) {
    const { tables, original } = setup();
    const r = await run(tables, extra, dbOpts);
    assert.equal(r.code, 1, nom);
    assert.match(r.logs, message, nom);
    assert.deepEqual(tables.project_analyses, original, `${nom} : rien n'est écrit`);
    assert.deepEqual(readdirSync(r.dir), [], `${nom} : aucune sauvegarde`);
    if (nom !== "désaccord avec la vue") assert.deepEqual(r.calls, [], `${nom} : aucun appel à l'IA`);
  }
  const ancienne = FICHES_A_JOUR.map((c) => (c.id === "c-pla" ? { ...c, cfc_codes: ["271", "285", "227", "283", "225.4"] } : c));
  const { tables, original } = setup(ancienne);
  const r = await run(tables);
  assert.equal(r.code, 1);
  assert.match(r.logs, /saisissez d'abord les fiches \(Plâtrerie porte encore « 283 »/);
  assert.deepEqual(tables.project_analyses, original);
  assert.deepEqual(r.calls, []);
  const passe = await run(setup(ancienne).tables, { verifierFiches: false });
  assert.equal(passe.code, 0, "--fiches-non-saisies laisse écrire");
});

test("écriture conditionnelle : une ligne qui bouge pendant la relecture arrête l'écriture ; la sauvegarde est déjà complète", async () => {
  const { tables } = setup();
  const dir = dossier();
  const logs: string[] = [];
  const code = await relire({
    ids: [P(1), P(2)],
    ecrire: true,
    sauvegardeDir: dir,
    repoRoot: process.cwd(),
    ajouter: null,
    confirmer: oui,
    log: (m) => logs.push(m),
    deps: {
      db: fakeDb(tables),
      // Une autre écriture passe pendant l'appel à l'IA du premier projet.
      analyze: analyzer([], (id) => {
        if (id === P(1)) tables.project_analyses[0].analyzed_at = "2026-11-15T05:00:00Z";
      }),
    },
  });
  assert.equal(code, 1);
  assert.match(logs.join("\n"), /l'analyse a changé depuis sa lecture/);
  assert.deepEqual(tables.project_analyses[0].trades, [t("273"), t("271", "faible")], "pas réécrite");
  const backup = JSON.parse(readFileSync(join(dir, readdirSync(dir)[0]), "utf8")) as Sauvegarde;
  assert.ok(backup.projets.every((x) => x.ancienne && x.prevue), "ancienne et prévue de chaque projet, avant la première écriture");
});

test("remise : laissée sans --forcer (code 1) ; avec --forcer, copie d'abord, puis remise, et la copie se remet elle-même", async () => {
  const { tables, original } = setup();
  const r = await run(tables);
  const fichier = join(r.dir, readdirSync(r.dir)[0]);
  // Une analyse plus récente passe ensuite sur le premier projet.
  Object.assign(tables.project_analyses.find((a) => a.project_id === P(1))!, { analyzed_at: "2026-11-16T05:00:00Z", trades: [t("23")] });
  const plusRecente = structuredClone(tables.project_analyses.find((a) => a.project_id === P(1))!);

  const logs: string[] = [];
  assert.equal(await restaurer({ repoRoot: process.cwd(), path: fichier, confirmer: oui, log: (m) => logs.push(m), deps: { db: fakeDb(tables) } }), 1);
  assert.match(logs.join("\n"), /Bilan : 1 remise\(s\), 0 déjà comme avant, 1 laissée\(s\) telle\(s\) quelle\(s\)/);
  assert.deepEqual(tables.project_analyses.find((a) => a.project_id === P(1)), plusRecente, "la plus récente n'est pas écrasée");

  assert.equal(await restaurer({ repoRoot: process.cwd(), path: fichier, confirmer: non, forcer: true, log: () => {}, deps: { db: fakeDb(tables) } }), 1, "pas confirmé");
  assert.deepEqual(tables.project_analyses.find((a) => a.project_id === P(1)), plusRecente);

  const logs2: string[] = [];
  assert.equal(await restaurer({ repoRoot: process.cwd(), path: fichier, confirmer: oui, forcer: true, log: (m) => logs2.push(m), deps: { db: fakeDb(tables) } }), 0, logs2.join("\n"));
  assert.deepEqual(strip(tables.project_analyses), strip(original));
  const copie = readdirSync(r.dir).find((f) => f.startsWith("remise-forcee-"))!;
  assert.ok(copie && existsSync(join(r.dir, copie)), "copie des lignes actuelles écrite");
  assert.equal(await restaurer({ repoRoot: process.cwd(), path: join(r.dir, copie), confirmer: oui, log: () => {}, deps: { db: fakeDb(tables) } }), 0);
  assert.deepEqual(strip([tables.project_analyses.find((a) => a.project_id === P(1))!]), strip([plusRecente]), "la copie remet la plus récente");
});

test("remise : déjà comme avant (code 0, sans confirmation ni écriture) ; panne d'écriture (code 1)", async () => {
  const { tables } = setup();
  const r = await run(tables);
  const fichier = join(r.dir, readdirSync(r.dir)[0]);
  assert.equal(await restaurer({ repoRoot: process.cwd(), path: fichier, confirmer: oui, log: () => {}, deps: { db: fakeDb(tables, { failUpdate: true }) } }), 1);
  assert.equal(await restaurer({ repoRoot: process.cwd(), path: fichier, confirmer: oui, log: () => {}, deps: { db: fakeDb(tables) } }), 0);
  let demande = false;
  const logs: string[] = [];
  const code = await restaurer({ repoRoot: process.cwd(), path: fichier, confirmer: async () => ((demande = true), true), log: (m) => logs.push(m), deps: { db: fakeDb(tables) } });
  assert.equal(code, 0);
  assert.equal(demande, false, "rien à écrire : pas de confirmation demandée");
  assert.match(logs.join("\n"), /Bilan : 0 remise\(s\), 2 déjà comme avant/);
});

test("remise : fichier absent ou d'une autre base", async () => {
  const logs: string[] = [];
  assert.equal(await restaurer({ repoRoot: process.cwd(), path: "/nulle/part.json", confirmer: oui, log: (m) => logs.push(m) }), 1);
  assert.match(logs[0], /Fichier de sauvegarde introuvable/);
  const { tables } = setup();
  const r = await run(tables);
  const fichier = join(r.dir, readdirSync(r.dir)[0]);
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://autre.supabase.co";
  try {
    const l2: string[] = [];
    assert.equal(await restaurer({ repoRoot: process.cwd(), path: fichier, confirmer: oui, log: (m) => l2.push(m), deps: { db: fakeDb(tables) } }), 1);
    assert.match(l2[0], /vient d'une autre base/);
  } finally {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
  }
});

test("sans ancienne analyse : la relecture l'insère, la remise la supprime ; une suppression ou une recréation n'est jamais forcée", async () => {
  const { tables } = setup();
  tables.project_analyses = tables.project_analyses.filter((a) => a.project_id !== P(2));
  const r = await run(tables);
  assert.equal(r.code, 0, r.logs);
  assert.ok(tables.project_analyses.some((a) => a.project_id === P(2)), "insérée");
  const fichier = join(r.dir, readdirSync(r.dir)[0]);

  // Elle bouge ensuite : sans --forcer, laissée ; avec --forcer, refusée (ce serait une suppression forcée).
  const p2 = tables.project_analyses.find((a) => a.project_id === P(2))!;
  p2.trades = [t("24")];
  const logs: string[] = [];
  assert.equal(await restaurer({ repoRoot: process.cwd(), path: fichier, confirmer: oui, log: (m) => logs.push(m), deps: { db: fakeDb(tables) } }), 1);
  assert.match(logs.join("\n"), /1 laissée/);
  const logs2: string[] = [];
  assert.equal(await restaurer({ repoRoot: process.cwd(), path: fichier, forcer: true, confirmer: oui, log: (m) => logs2.push(m), deps: { db: fakeDb(tables) } }), 1);
  assert.match(logs2.join("\n"), /une remise forcée ne supprime ni ne recrée une analyse/);
  assert.deepEqual(tables.project_analyses.find((a) => a.project_id === P(2))!.trades, [t("24")], "pas supprimée");

  // Remise normale : encore telle qu'écrite, elle est supprimée (le chantier sera réanalysé normalement).
  p2.trades = REPONSES[P(2)].trades;
  assert.equal(await restaurer({ repoRoot: process.cwd(), path: fichier, confirmer: oui, log: () => {}, deps: { db: fakeDb(tables) } }), 0);
  assert.equal(tables.project_analyses.some((a) => a.project_id === P(2)), false, "supprimée");

  // Recréation forcée refusée : l'analyse a disparu entre-temps alors qu'il y en avait une avant.
  const second = setup();
  const r2 = await run(second.tables);
  second.tables.project_analyses = second.tables.project_analyses.filter((a) => a.project_id !== P(1));
  const logs3: string[] = [];
  const f2 = join(r2.dir, readdirSync(r2.dir)[0]);
  assert.equal(await restaurer({ repoRoot: process.cwd(), path: f2, forcer: true, confirmer: oui, log: (m) => logs3.push(m), deps: { db: fakeDb(second.tables) } }), 1);
  assert.match(logs3.join("\n"), /ne supprime ni ne recrée/);
  assert.equal(second.tables.project_analyses.some((a) => a.project_id === P(1)), false, "pas recréée");
});

test("sauvegarde abîmée : refusée en entier avant toute lecture ou écriture", async () => {
  const { tables } = setup();
  const r = await run(tables);
  const fichier = join(r.dir, readdirSync(r.dir)[0]);
  const bonne = JSON.parse(readFileSync(fichier, "utf8")) as Sauvegarde;
  const apres = structuredClone(tables.project_analyses);
  const abimees: [string, (b: Sauvegarde) => void, RegExp][] = [
    ["trades objet", (b) => ((b.projets[1].ancienne as { trades: unknown }).trades = { cfc: "25" }), /trades n'est pas un tableau/],
    ["autre chantier", (b) => (b.projets[1].ancienne!.project_id = P(1)), /celle d'un autre chantier/],
    ["colonne inconnue", (b) => ((b.projets[0].ancienne as Record<string, unknown>).cle_resume = "x"), /colonne inconnue cle_resume/],
    ["code inconnu", (b) => ((b.projets[0].ancienne as { trades: unknown }).trades = [{ cfc: "999", confidence: "haute", reason: "r" }]), /code inconnu 999/],
    ["confiance inconnue", (b) => ((b.projets[0].prevue as { trades: unknown }).trades = [{ cfc: "25", confidence: "sûre", reason: "r" }]), /confiance inconnue/],
    ["identifiant invalide", (b) => (b.projets[0].project_id = "pully"), /identifiant de chantier invalide/],
    ["ajout sans ancienne", (b) => ((b.mode = "ajout"), (b.projets[0].ancienne = null)), /mode ajout sans ancienne analyse/],
  ];
  for (const [nom, abime, message] of abimees) {
    const b = structuredClone(bonne);
    abime(b);
    const chemin = join(r.dir, `abimee-${nom.replace(/\s/g, "-")}.json`);
    writeFileSync(chemin, JSON.stringify(b));
    const logs: string[] = [];
    let demande = false;
    const code = await restaurer({ repoRoot: process.cwd(), path: chemin, confirmer: async () => ((demande = true), true), log: (m) => logs.push(m), deps: { db: fakeDb(tables) } });
    assert.equal(code, 1, nom);
    assert.match(logs.join("\n"), message, nom);
    assert.match(logs.join("\n"), /Fichier de sauvegarde refusé, rien n'est fait/, nom);
    assert.equal(demande, false, `${nom} : pas de confirmation demandée`);
    assert.deepEqual(tables.project_analyses, apres, `${nom} : rien n'est écrit`);
  }
});

test("relecture : une réponse qui n'est pas une analyse valable n'est jamais écrite", async () => {
  const { tables, original } = setup();
  const dir = dossier();
  const logs: string[] = [];
  const code = await relire({
    ids: [P(1), P(2)],
    ecrire: true,
    sauvegardeDir: dir,
    repoRoot: process.cwd(),
    ajouter: null,
    confirmer: oui,
    log: (m) => logs.push(m),
    deps: {
      db: fakeDb(tables),
      analyze: async (p) =>
        ({ analysis: { ...REPONSES[p.id], work_type: "chantier" }, usage: { input: 1, cacheWrite: 0, cacheRead: 0, output: 1 }, model: "m" }) as never,
    },
  });
  assert.equal(code, 1);
  assert.match(logs.join("\n"), /n'est pas une analyse valable \(type de travaux inconnu chantier\)/);
  assert.deepEqual(tables.project_analyses, original);
  assert.deepEqual(readdirSync(dir), [], "aucune sauvegarde");
});

test("fiches : reconnues sans nom écrit en dur ; le récapitulatif dit « fiches non vérifiées » avec --fiches-non-saisies", async () => {
  const autre = FICHES_A_JOUR.map((c) => (c.id === "c-uni" ? { ...c, cfc_codes: [...c.cfc_codes, "283.4"] } : c));
  const r = await run(setup(autre).tables);
  assert.equal(r.code, 1);
  assert.match(r.logs, /283\.4 est porté par plusieurs entreprises \(Charpente, Menuiserie\)/);
  const mauvaise = FICHES_A_JOUR.map((c) => (c.id === "c-cha" ? { ...c, cfc_codes: ["214", "224"] } : c.id === "c-uni" ? { ...c, cfc_codes: ["273", "283.4"] } : c));
  assert.match((await run(setup(mauvaise).tables)).logs, /283\.4 est porté par Menuiserie, qui n'est pas la charpente/);
  const incomplete = FICHES_A_JOUR.map((c) => (c.id === "c-pla" ? { ...c, cfc_codes: ["271", "285", "283.2", "283.3"] } : c));
  assert.match((await run(setup(incomplete).tables)).logs, /Plâtrerie \(271\) ne porte pas 283\.1, 283\.5/);
  // Mode ajout : seulement si l'ajout touche aux faux-plafonds.
  assert.equal((await run(setup(incomplete).tables, { ajouter: ["281.6", "282.4"] })).code, 0);
  assert.equal((await run(setup(incomplete).tables, { ajouter: ["283.4"] })).code, 1);
  const passe = await run(setup(incomplete).tables, { verifierFiches: false });
  assert.equal(passe.code, 0);
  assert.match(passe.logs, /fiches non vérifiées : Plâtrerie \(271\) ne porte pas 283\.1, 283\.5/);
});

test("remise forcée : la copie refuse un dossier dans le dépôt ; le récapitulatif nomme les lignes forcées", async () => {
  const { tables } = setup();
  const r = await run(tables);
  const fichier = join(r.dir, readdirSync(r.dir)[0]);
  tables.project_analyses[0].trades = [t("23")];
  const logs: string[] = [];
  assert.equal(await restaurer({ repoRoot: r.dir, path: fichier, forcer: true, confirmer: oui, log: (m) => logs.push(m), deps: { db: fakeDb(tables) } }), 1);
  assert.match(logs.join("\n"), /La copie d'une remise forcée doit aller hors du dépôt/);
  const logs2: string[] = [];
  assert.equal(await restaurer({ repoRoot: process.cwd(), path: fichier, forcer: true, confirmer: oui, log: (m) => logs2.push(m), deps: { db: fakeDb(tables) } }), 0);
  assert.match(logs2.join("\n"), new RegExp(`forcée : ${P(1)}`));
});

test("remise : une lecture impossible en chemin donne le bilan, pas une exception", async () => {
  const { tables } = setup();
  const r = await run(tables);
  const fichier = join(r.dir, readdirSync(r.dir)[0]);
  let lectures = 0;
  const db = fakeDb(tables);
  const panne = {
    from: (table: string) => {
      const real = (db as unknown as { from: (t: string) => Record<string, (...a: unknown[]) => unknown> }).from(table);
      return {
        ...real,
        select: (...a: unknown[]) => {
          lectures++;
          // Lectures 1-2 : décision ; 3 : relecture avant la première remise ; 4 : panne avant la seconde.
          if (lectures === 4) return { eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: { message: "réseau coupé" } }) }) };
          return real.select(...a);
        },
      };
    },
  } as unknown as Db;
  const logs: string[] = [];
  const code = await restaurer({ repoRoot: process.cwd(), path: fichier, confirmer: oui, log: (m) => logs.push(m), deps: { db: panne } });
  assert.equal(code, 1);
  assert.match(logs.join("\n"), /Lecture impossible sur .* \(réseau coupé\) ; arrêt/);
  assert.match(logs.join("\n"), /Bilan : 1 remise\(s\).*1 en échec/);
});

test("une sauvegarde qui ne pourrait pas être remise empêche l'écriture (ancienne ligne hors liste)", async () => {
  const { tables, original } = setup();
  // Ancienne analyse avec un code absent de la liste actuelle : écrire serait sans retour possible.
  tables.project_analyses[0].trades = [{ cfc: "97", confidence: "haute", reason: "ancien code" }];
  const avant = structuredClone(tables.project_analyses);
  const r = await run(tables);
  assert.equal(r.code, 1);
  assert.match(r.logs, /la sauvegarde ne pourrait pas être remise \(entrée 1 \(00000000-0000-4000-8000-000000000001\), ancienne analyse : métier 1 : code inconnu 97\)/);
  assert.deepEqual(tables.project_analyses, avant, "rien n'est écrit");
  assert.deepEqual(readdirSync(r.dir), [], "aucune sauvegarde");
  void original;
});

test("mode ajout : un chantier pas touché dit pourquoi (déjà présent ou non noté), avec les codes et le résumé de l'IA", async () => {
  const { tables } = setup();
  tables.project_analyses[1].trades = [t("25"), t("281.6", "moyenne")];
  const r = await run(tables, { ecrire: false, sauvegardeDir: null, ajouter: ["281.6", "282.4"] });
  assert.equal(r.code, 0, r.logs);
  assert.match(r.logs, /pas touché : 281\.6, 282\.4 non noté par l'IA\n  l'IA a noté : 283\.4 haute\n  son résumé : Faux-plafonds bois/);
  assert.match(r.logs, /ajout : 282\.4 moyenne/);
  const deja = setup();
  deja.tables.project_analyses[1].trades = [t("25"), t("281.6", "moyenne"), t("282.4", "faible")];
  const r2 = await run(deja.tables, { ecrire: false, sauvegardeDir: null, ajouter: ["281.6", "282.4"] });
  assert.match(r2.logs, /pas touché : 281\.6, 282\.4 déjà présent/);
});

test("fiches : le refus cite --fiches-non-saisies ; le drapeau vaut aussi pour un ajout de 283.x", async () => {
  const incomplete = FICHES_A_JOUR.map((c) => (c.id === "c-pla" ? { ...c, cfc_codes: ["271", "285", "283.2", "283.3"] } : c));
  const r = await run(setup(incomplete).tables, { ajouter: ["283.4"] });
  assert.equal(r.code, 1);
  assert.match(r.logs, /Si ces fiches sont voulues ainsi : relancez avec --fiches-non-saisies/);
  const passe = await run(setup(incomplete).tables, { ajouter: ["283.4"], verifierFiches: false });
  assert.equal(passe.code, 0, passe.logs);
  assert.match(passe.logs, /fiches non vérifiées : Plâtrerie \(271\) ne porte pas 283\.1, 283\.5/);
});

test("fiches : le carrelage doit porter la pierre naturelle (281.4, 282.2)", async () => {
  const sansPierre = FICHES_A_JOUR.map((c) => (c.id === "c-car" ? { ...c, cfc_codes: ["281.6", "282.4"] } : c));
  const r = await run(setup(sansPierre).tables);
  assert.equal(r.code, 1);
  assert.match(r.logs, /Carrelage \(281\.6\) ne porte pas 281\.4, 282\.2 \(pierre naturelle\)/);
  assert.equal((await run(setup(sansPierre).tables, { ajouter: ["281.6", "282.4"] })).code, 0, "ajout de carrelage : pas en jeu");
  assert.equal((await run(setup(sansPierre).tables, { ajouter: ["281.4"] })).code, 1, "ajout de pierre : en jeu");
});

test("remettre puis relancer en mode ajout : la nouvelle confiance remplace celle de la première relecture", async () => {
  const { tables, original } = setup();
  const premier = await run(tables, { ajouter: ["281.6", "282.4"] });
  assert.equal(premier.code, 0, premier.logs);
  assert.equal((tables.project_analyses[1].trades as { cfc: string; confidence: string }[]).find((x) => x.cfc === "281.6")!.confidence, "moyenne");
  const fichier = join(premier.dir, readdirSync(premier.dir)[0]);
  assert.equal(await restaurer({ repoRoot: process.cwd(), path: fichier, confirmer: oui, log: () => {}, deps: { db: fakeDb(tables) } }), 0);
  assert.deepEqual(tables.project_analyses, original, "remis à l'identique");

  // La consigne a changé : l'IA note maintenant le carrelage en « faible ». La même liste se relance telle quelle.
  const logs: string[] = [];
  const dir = dossier();
  const code = await relire({
    ids: [P(1), P(2)],
    ecrire: true,
    sauvegardeDir: dir,
    repoRoot: process.cwd(),
    ajouter: ["281.6", "282.4"],
    confirmer: oui,
    log: (m) => logs.push(m),
    deps: {
      db: fakeDb(tables),
      analyze: async (p) => {
        const a = structuredClone(REPONSES[p.id]);
        a.trades = a.trades.map((x) => (x.cfc.startsWith("28") ? { ...x, confidence: "faible", reason: "carrelage possible" } : x));
        return { analysis: a, usage: { input: 1, cacheWrite: 0, cacheRead: 0, output: 1 }, model: "m" } as never;
      },
    },
  });
  assert.equal(code, 0, logs.join("\n"));
  const trades = tables.project_analyses[1].trades as { cfc: string; confidence: string; reason: string }[];
  assert.deepEqual(trades.map((x) => `${x.cfc} ${x.confidence}`), ["25 haute", "281 moyenne", "281.6 faible", "282.4 faible"], "pas de doublon, nouvelle confiance");
  assert.equal(readdirSync(dir).length, 1, "une nouvelle sauvegarde, distincte de la première");
});
