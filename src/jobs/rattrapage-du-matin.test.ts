import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { COLLECT_LOST_MS } from "@/push/send";
import { controlerLesNotesOubliees, marquerLesCollectesPerdues, messageCollectePerdue, PASSAGE_PERDU, rattraperLeMatin } from "./rattrapage-du-matin";
import { executeJob, RELANCES_DEJA_EN_COURS } from "./run";
import { controlerLesNotesDuLot, TEMPS_DE_LA_TACHE_PASSE } from "./notes-du-matin";

// Le filet de 6 h 15 (tâche « followups » du matin) sur le matin du 24.11.2026 rejoué en mémoire : faux client, aucune base,
// aucune alerte envoyée, aucune IA.

const iso = (s: string) => new Date(s).toISOString();
const M = Date.parse("2026-11-24T06:15:37Z");
const LOT = "75750df0-7ad9-403f-87c7-dbdb82962318";

function matinDu24(): Record<string, Record<string, unknown>[]> {
  const collecte = (id: string, source: string, plus: Record<string, unknown>): Record<string, unknown> => ({
    id,
    type: "collect",
    status: "done",
    created_at: iso("2026-11-24T05:01:11Z"),
    started_at: iso("2026-11-24T05:01:14Z"),
    finished_at: iso("2026-11-24T05:01:20Z"),
    payload: { daily: LOT, sources: [source] },
    result: { summaries: [{ source, status: "success", fetched: 1, created: 0 }], analysis: null },
    ...plus,
  });
  return {
    jobs: [
      { id: LOT, type: "daily", status: "done", created_at: iso("2026-11-24T05:01:05Z"), payload: { matin: true }, alerted_at: null, result: {} },
      collecte("c-ne", "ne_sitn", {}),
      collecte("c-ge", "ge_sitg", { finished_at: iso("2026-11-24T05:01:41Z") }),
      collecte("c-simap", "simap", {}),
      collecte("c-fr", "fr_fo", {}),
      // Vaud : coupée par l'hébergeur pendant le tri, restée « en cours ».
      collecte("c-vd", "vd_camac", { status: "running", finished_at: null, result: null }),
      // Une collecte à la demande qui tourne en ce moment : pas perdue.
      { ...collecte("c-recente", "vd_camac", {}), status: "running", created_at: iso("2026-11-24T06:10:00Z"), payload: { sources: ["vd_camac"] } },
    ],
    collector_runs: [
      { id: "r-vd", source: "vd_camac", status: "running", started_at: iso("2026-11-24T05:01:15Z"), finished_at: null, error: null },
      { id: "r-vd-hier", source: "vd_camac", status: "success", started_at: iso("2026-11-23T05:01:17Z"), finished_at: iso("2026-11-23T05:01:21Z"), error: null },
      { id: "r-ge", source: "ge_sitg", status: "success", started_at: iso("2026-11-24T05:01:15Z"), finished_at: iso("2026-11-24T05:01:38Z"), error: null },
    ],
  };
}

/** Un faux contrôle des notes qui pose la marque comme le vrai (une seule fois) et dit « sans écart ». */
function fauxControle(tables: Record<string, Record<string, unknown>[]>) {
  const appels: { collecte: string; lot: string; fin?: number }[] = [];
  const controler = (async (_admin, { collecte, lot }, reglages) => {
    appels.push({ collecte, lot, fin: reglages?.fin });
    const l = tables.jobs.find((j) => j.id === lot)!;
    const p = l.payload as Record<string, unknown>;
    if (p.notes_par) return null;
    l.payload = { ...p, notes_par: collecte };
    return { etat: "sans_ecart", paires: 15_330, tranches: 26 };
  }) as typeof controlerLesNotesDuLot;
  return { appels, controler };
}

test("collecte perdue : la tâche et son passage resté « en cours » passent en échec, avec un message simple ; rien d'autre n'est touché", async () => {
  const c = clientLot(matinDu24());
  const perdues = await marquerLesCollectesPerdues(c as never, M);
  assert.deepEqual(perdues, [{ id: "c-vd", lot: LOT, sources: ["vd_camac"] }]);
  const vd = c.tables.jobs.find((j) => j.id === "c-vd")!;
  assert.equal(vd.status, "error");
  assert.equal(vd.error, "La collecte de Vaud ne s'est pas terminée : l'hébergeur l'a arrêtée avant la fin. Ce qui n'a pas été lu ou trié sera repris à la prochaine collecte.");
  assert.equal(vd.finished_at, new Date(M).toISOString());
  assert.equal(c.tables.jobs.find((j) => j.id === "c-recente")!.status, "running", "une collecte de moins d'un quart d'heure n'est pas perdue");
  assert.deepEqual(
    c.tables.collector_runs.map((r) => [r.id, r.status, r.error]),
    [
      ["r-vd", "error", PASSAGE_PERDU],
      ["r-vd-hier", "success", null],
      ["r-ge", "success", null],
    ],
  );
  // Un second passage ne trouve plus rien.
  assert.deepEqual(await marquerLesCollectesPerdues(c as never, M + 1000), []);
});

test("collecte perdue : une tâche qui finit juste avant l'écriture garde son résultat", async () => {
  const t = matinDu24();
  const c = clientLot(t);
  // La tâche se termine entre la lecture et l'écriture : l'écriture ne vise que les tâches encore en file ou en cours.
  const from = c.from.bind(c);
  (c as { from: typeof from }).from = (table: string) => {
    const b = from(table);
    if (table === "jobs") {
      const update = b.update;
      b.update = ((v: Record<string, unknown>) => {
        Object.assign(t.jobs.find((j) => j.id === "c-vd")!, { status: "done", result: { fini: true } });
        return update(v);
      }) as typeof update;
    }
    return b;
  };
  const perdues = await marquerLesCollectesPerdues(c as never, M);
  assert.deepEqual(perdues, []);
  assert.equal(t.jobs.find((j) => j.id === "c-vd")!.status, "done");
});

test("message d'une collecte perdue : démarrée ou non, une ou plusieurs sources", () => {
  assert.equal(messageCollectePerdue(["vd_camac"], false), "La collecte de Vaud n'a pas démarré. Ce qui n'a pas été lu ou trié sera repris à la prochaine collecte.");
  assert.match(messageCollectePerdue(["vd_camac", "ge_sitg"], true), /^La collecte de Vaud et de Genève ne s'est pas terminée/);
  assert.match(messageCollectePerdue([], true), /^La collecte ne s'est pas terminée/);
});

test("notes oubliées : contrôlées une fois pour le lot, gardées dans la collecte perdue ; un lot déjà contrôlé ou encore en cours est laissé", async () => {
  const t = matinDu24();
  // Un lot à la demande de 05:30 déjà contrôlé, et un de 06:05 encore en cours.
  t.jobs.push(
    { id: "lot-ok", type: "daily", status: "done", created_at: iso("2026-11-24T05:30:00Z"), payload: { notes_par: "x" }, alerted_at: iso("2026-11-24T05:31:00Z"), result: {} },
    { id: "lot-jeune", type: "daily", status: "done", created_at: iso("2026-11-24T06:05:00Z"), payload: {}, alerted_at: null, result: {} },
  );
  const c = clientLot(t);
  const { appels, controler } = fauxControle(c.tables);
  const perdues = await marquerLesCollectesPerdues(c as never, M);
  const faits = await controlerLesNotesOubliees(c as never, perdues, { maintenant: M, controler });
  assert.deepEqual(appels.map((a) => [a.collecte, a.lot]), [["c-vd", LOT]]);
  assert.ok(appels[0].fin! > M, "le contrôle a une heure de fin");
  assert.equal(faits[0].notes?.etat, "sans_ecart");
  // Rejoué : la marque est posée, plus rien.
  assert.deepEqual(await controlerLesNotesOubliees(c as never, [], { maintenant: M + 1000, controler }), []);
});

test("notes oubliées : sans collecte perdue, le résultat va dans la dernière collecte finie ; un lot sans collecte (arrêté) est laissé", async () => {
  const t = matinDu24();
  t.jobs = t.jobs.filter((j) => j.id !== "c-vd" && j.id !== "c-recente");
  t.jobs.push({ id: "lot-arrete", type: "daily", status: "done", created_at: iso("2026-11-24T05:40:00Z"), payload: { matin: true }, alerted_at: iso("2026-11-24T05:40:01Z"), result: { skipped: "…" } });
  const c = clientLot(t);
  const { appels, controler } = fauxControle(c.tables);
  await controlerLesNotesOubliees(c as never, [], { maintenant: M, controler });
  assert.deepEqual(appels.map((a) => [a.collecte, a.lot]), [["c-ge", LOT]]);
});

/** Le matin du 24 sans Vaud perdue : toutes les collectes du lot finies ; le vrai contrôle des notes répond « sans écart ». */
function lotFini(marque: Record<string, unknown> = {}, notesDeGe?: unknown) {
  const t = matinDu24();
  t.jobs = t.jobs.filter((j) => j.id !== "c-vd" && j.id !== "c-recente");
  Object.assign(t.jobs.find((j) => j.id === LOT)!.payload as Record<string, unknown>, marque);
  if (notesDeGe !== undefined) (t.jobs.find((j) => j.id === "c-ge")!.result as Record<string, unknown>).notes = notesDeGe;
  const c = clientLot(t, { rpc: (nom) => (nom === "notes_verifier_tranche" ? { data: { ecarts: 0, repare: false, paires: 50 }, error: null } : { data: null, error: null }) });
  return { c, lot: () => t.jobs.find((j) => j.id === LOT)!.payload as Record<string, unknown>, notesDe: (id: string) => (t.jobs.find((j) => j.id === id)!.result as Record<string, unknown>).notes };
}
const tranches = (c: ReturnType<typeof clientLot>) => c.rpcs.filter((r) => r.nom === "notes_verifier_tranche").length;
const silence = async <T>(f: () => Promise<T>) => {
  const [e, w] = [console.error, console.warn];
  console.error = console.warn = () => {};
  try {
    return await f();
  } finally {
    [console.error, console.warn] = [e, w];
  }
};
const ARRETE_FAUTE_DE_TEMPS = { etat: "impossible", raison: "delai", detail: TEMPS_DE_LA_TACHE_PASSE, etape: "controle", passees: 0 };

test("notes : la dernière collecte n'a plus le temps de commencer le contrôle — aucune marque, le filet de 6 h 15 le fait", async () => {
  const { c, lot, notesDe } = lotFini();
  // La dernière collecte du lot finit à 14 min moins 10 s : moins que le temps d'un contrôle.
  const r = await silence(() => controlerLesNotesDuLot(c as never, { collecte: "c-ge", lot: LOT }, { fin: Date.now() + 10_000 }));
  assert.equal(r, null);
  assert.equal(lot().notes_par, undefined);
  assert.equal(tranches(c), 0);
  const faits = await silence(() => controlerLesNotesOubliees(c as never, [], { maintenant: M }));
  assert.deepEqual(faits.map((f) => [f.lot, f.notes?.etat]), [[LOT, "sans_ecart"]]);
  assert.equal(lot().notes_par, "c-ge");
  assert.equal(tranches(c), 12, "un seul contrôle");
  assert.equal((notesDe("c-ge") as { etat: string }).etat, "sans_ecart");
});

test("notes : un contrôle arrêté faute de temps (« impossible », délai) est repris une fois par le filet, dans la même collecte", async () => {
  const { c, lot, notesDe } = lotFini({ notes_par: "c-ge", notes_le: iso("2026-11-24T05:14:50Z") }, ARRETE_FAUTE_DE_TEMPS);
  const faits = await silence(() => controlerLesNotesOubliees(c as never, [], { maintenant: M }));
  assert.deepEqual(faits.map((f) => [f.lot, f.notes?.etat]), [[LOT, "sans_ecart"]]);
  assert.equal(lot().notes_par, "c-ge");
  assert.equal(lot().notes_reprise, "c-ge", "la reprise est marquée");
  assert.equal((notesDe("c-ge") as { etat: string }).etat, "sans_ecart", "le résultat de la reprise remplace l'ancien");
  assert.equal(tranches(c), 12);
  // Rejoué (un second filet le même matin) : plus rien.
  assert.deepEqual(await silence(() => controlerLesNotesOubliees(c as never, [], { maintenant: M + 1000 })), []);
  assert.equal(tranches(c), 12);
});

test("notes : deux filets en même temps sur un contrôle à reprendre — une seule reprise, un seul contrôle", async () => {
  const { c } = lotFini({ notes_par: "c-ge", notes_le: iso("2026-11-24T05:14:50Z") }, { etat: "impossible", raison: "delai", detail: "pas de réponse en 30 s", etape: "controle", tranche: 4, tranches: 26, passees: 4 });
  const [a, b] = await silence(() => Promise.all([controlerLesNotesOubliees(c as never, [], { maintenant: M }), controlerLesNotesOubliees(c as never, [], { maintenant: M })]));
  assert.equal([...a, ...b].filter((f) => f.notes).length, 1);
  assert.equal(tranches(c), 12);
});

test("notes : un contrôle marqué qui a abouti, ou en erreur de la base, ou peut-être encore en cours, n'est pas repris", async () => {
  for (const notes of [{ etat: "sans_ecart", paires: 15_330, tranches: 26 }, { etat: "impossible", raison: "erreur", detail: "connexion coupée", etape: "controle", passees: 2 }]) {
    const { c } = lotFini({ notes_par: "c-ge", notes_le: iso("2026-11-24T05:02:00Z") }, notes);
    assert.deepEqual(await silence(() => controlerLesNotesOubliees(c as never, [], { maintenant: M })), []);
    assert.equal(tranches(c), 0);
  }
  // Marqué il y a 5 minutes, sans résultat : il tourne peut-être encore (un autre filet, une collecte à la demande) ; laissé.
  const recent = lotFini({ notes_par: "c-ge", notes_le: new Date(M - 5 * 60_000).toISOString() });
  assert.deepEqual(await silence(() => controlerLesNotesOubliees(recent.c as never, [], { maintenant: M })), []);
  // Une marque d'avant ce lot, sans heure : laissée aussi (on ne sait pas).
  const ancienne = lotFini({ notes_par: "c-ge" });
  assert.deepEqual(await silence(() => controlerLesNotesOubliees(ancienne.c as never, [], { maintenant: M })), []);
});

test("notes : un contrôle coupé net (marqué il y a plus de 15 minutes, aucun résultat) est repris une fois", async () => {
  const { c, lot } = lotFini({ notes_par: "c-ge", notes_le: iso("2026-11-24T05:14:00Z") });
  const faits = await silence(() => controlerLesNotesOubliees(c as never, [], { maintenant: M }));
  assert.deepEqual(faits.map((f) => [f.lot, f.notes?.etat]), [[LOT, "sans_ecart"]]);
  assert.equal(lot().notes_reprise, "c-ge");
});

test("rattraperLeMatin : collectes perdues puis notes ; le lot n'a plus de collecte en cours, l'alerte peut suivre", async () => {
  const c = clientLot(matinDu24());
  const r = await rattraperLeMatin(c as never, M);
  assert.equal(r.perdues, 1);
  const enCours = c.tables.jobs.filter((j) => j.type === "collect" && (j.payload as Record<string, unknown>).daily === LOT && j.status === "running");
  assert.equal(enCours.length, 0);
  // Le vrai contrôle des notes a tourné (faux client : notes_verifier_tranche répond null, contrôle impossible, jamais « sans écart »).
  assert.equal(r.notes.length, 1);
  assert.equal(r.notes[0].lot, LOT);
  assert.equal(r.notes[0].etat, "impossible");
  assert.equal((c.tables.jobs.find((j) => j.id === LOT)!.payload as Record<string, unknown>).notes_par, "c-vd");
});

test("followups du matin : le rattrapage passe avant la règle « une seule préparation des relances », et son résultat est gardé", async () => {
  const c = clientLot({
    jobs: [
      { id: "a", type: "followups", status: "running", created_at: iso("2026-11-24T06:14:00Z"), started_at: iso("2026-11-24T06:14:01Z"), created_by: null, payload: {} },
      { id: "b", type: "followups", status: "queued", created_at: iso("2026-11-24T06:15:00Z"), started_at: null, created_by: null, payload: { matin: true } },
    ],
  });
  const vus: number[] = [];
  await executeJob("b", {
    supabase: c as never,
    maintenant: () => M,
    rattraper: async () => (vus.push(1), { perdues: 1, notes: [{ lot: LOT, etat: "sans_ecart" }] }),
  });
  const b = c.tables.jobs.find((j) => j.id === "b")!;
  assert.equal(b.status, "done");
  assert.deepEqual(vus, [1]);
  const r = b.result as Record<string, unknown>;
  assert.equal(r.skipped, RELANCES_DEJA_EN_COURS);
  assert.deepEqual(r.rattrapage, { perdues: 1, notes: [{ lot: LOT, etat: "sans_ecart" }] });
});

test("followups lancé à la main (sans matin) : aucun rattrapage", async () => {
  const c = clientLot({
    jobs: [
      { id: "a", type: "followups", status: "running", created_at: iso("2026-11-24T10:00:00Z"), started_at: iso("2026-11-24T10:00:01Z"), created_by: null, payload: {} },
      { id: "b", type: "followups", status: "queued", created_at: iso("2026-11-24T10:01:00Z"), started_at: null, created_by: null, payload: {} },
    ],
  });
  let appele = false;
  await executeJob("b", { supabase: c as never, maintenant: () => Date.parse("2026-11-24T10:01:05Z"), rattraper: async () => ((appele = true), { perdues: 0, notes: [] }) });
  assert.equal(appele, false);
  assert.deepEqual(c.tables.jobs.find((j) => j.id === "b")!.result, { skipped: RELANCES_DEJA_EN_COURS });
});

test("une collecte n'est perdue qu'après COLLECT_LOST_MS, plus long que la coupure de l'hébergeur", () => {
  assert.ok(COLLECT_LOST_MS > 15 * 60_000);
});
