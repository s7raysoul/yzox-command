import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { previewMatches, type CompanyForMatch } from "./apercu";
import type { Analysis } from "./prompt";
import { relire, restaurer, type Db, type Deps, type Sauvegarde } from "./relecture";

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
  company("c-car", "Carrelage", ["281.6", "282.4"]),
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
    project_triage: [],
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
  assert.match(r.logs, /la tâche de 5 h 45 peut préparer des brouillons/);
  assert.match(r.logs, /⚠ Menuiserie a déjà sur ce chantier : une offre \(brouillon\)/);
  assert.match(r.logs, /La vue retrouve exactement la prévision/);
  assert.deepEqual(tables.project_analyses.find((a) => a.project_id === P(1))!.trades, REPONSES[P(1)].trades);
  const [fichier] = readdirSync(r.dir);
  const logs: string[] = [];
  const code = await restaurer({ path: join(r.dir, fichier), confirmer: oui, log: (m) => logs.push(m), deps: { db: fakeDb(tables) } });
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
  assert.match((p2.trades as { reason: string }[])[2].reason, /^logements neufs \(relecture du \d\d\.\d\d\.\d{4}\)$/);
  assert.deepEqual(tables.project_analyses.find((a) => a.project_id === P(1)), original[0], "rien à ajouter : pas touché");
  const [fichier] = readdirSync(r.dir);
  assert.equal(await restaurer({ path: join(r.dir, fichier), confirmer: oui, log: () => {}, deps: { db: fakeDb(tables) } }), 0);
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
  assert.equal(await restaurer({ path: fichier, confirmer: oui, log: (m) => logs.push(m), deps: { db: fakeDb(tables) } }), 1);
  assert.match(logs.join("\n"), /Bilan : 1 remise\(s\), 0 déjà comme avant, 1 laissée\(s\) telle\(s\) quelle\(s\)/);
  assert.deepEqual(tables.project_analyses.find((a) => a.project_id === P(1)), plusRecente, "la plus récente n'est pas écrasée");

  assert.equal(await restaurer({ path: fichier, confirmer: non, forcer: true, log: () => {}, deps: { db: fakeDb(tables) } }), 1, "pas confirmé");
  assert.deepEqual(tables.project_analyses.find((a) => a.project_id === P(1)), plusRecente);

  const logs2: string[] = [];
  assert.equal(await restaurer({ path: fichier, confirmer: oui, forcer: true, log: (m) => logs2.push(m), deps: { db: fakeDb(tables) } }), 0, logs2.join("\n"));
  assert.deepEqual(strip(tables.project_analyses), strip(original));
  const copie = readdirSync(r.dir).find((f) => f.startsWith("remise-forcee-"))!;
  assert.ok(copie && existsSync(join(r.dir, copie)), "copie des lignes actuelles écrite");
  assert.equal(await restaurer({ path: join(r.dir, copie), confirmer: oui, log: () => {}, deps: { db: fakeDb(tables) } }), 0);
  assert.deepEqual(strip([tables.project_analyses.find((a) => a.project_id === P(1))!]), strip([plusRecente]), "la copie remet la plus récente");
});

test("remise : déjà comme avant (code 0, sans confirmation ni écriture) ; panne d'écriture (code 1)", async () => {
  const { tables } = setup();
  const r = await run(tables);
  const fichier = join(r.dir, readdirSync(r.dir)[0]);
  assert.equal(await restaurer({ path: fichier, confirmer: oui, log: () => {}, deps: { db: fakeDb(tables, { failUpdate: true }) } }), 1);
  assert.equal(await restaurer({ path: fichier, confirmer: oui, log: () => {}, deps: { db: fakeDb(tables) } }), 0);
  let demande = false;
  const logs: string[] = [];
  const code = await restaurer({ path: fichier, confirmer: async () => ((demande = true), true), log: (m) => logs.push(m), deps: { db: fakeDb(tables) } });
  assert.equal(code, 0);
  assert.equal(demande, false, "rien à écrire : pas de confirmation demandée");
  assert.match(logs.join("\n"), /Bilan : 0 remise\(s\), 2 déjà comme avant/);
});

test("remise : fichier absent ou d'une autre base", async () => {
  const logs: string[] = [];
  assert.equal(await restaurer({ path: "/nulle/part.json", confirmer: oui, log: (m) => logs.push(m) }), 1);
  assert.match(logs[0], /Fichier de sauvegarde introuvable/);
  const { tables } = setup();
  const r = await run(tables);
  const fichier = join(r.dir, readdirSync(r.dir)[0]);
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://autre.supabase.co";
  try {
    const l2: string[] = [];
    assert.equal(await restaurer({ path: fichier, confirmer: oui, log: (m) => l2.push(m), deps: { db: fakeDb(tables) } }), 1);
    assert.match(l2[0], /vient d'une autre base/);
  } finally {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
  }
});
