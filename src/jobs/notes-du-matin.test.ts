import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { controler, controlerLesNotesDuLot, lireReponse, type ControleDesNotes } from "./notes-du-matin";

// Le contrôle des notes à la fin du lot (notes_verifier, 20261117557000) : fausse base en mémoire, aucune vraie fonction appelée,
// rien écrit nulle part. Les réponses de la base sont données dans l'ordre des appels.

const LOT = "11111111-1111-4111-8111-111111111111";
const COLLECTE = "22222222-2222-4222-8222-222222222222";
type Reponse = { data?: unknown; error?: { message: string; code?: string } | null; jamais?: boolean; leve?: boolean };

function base({ restantes = 0, notesPar = null as string | null, reponses = [] as Reponse[] } = {}) {
  const lot: Record<string, unknown> = { id: LOT, payload: { matin: true, ...(notesPar ? { notes_par: notesPar } : {}) } };
  const collecte: Record<string, unknown> = { id: COLLECTE, result: { summaries: [{ source: "vd" }], analysis: null } };
  const appels: string[] = [];
  const client = {
    rpc: (nom: string) => {
      appels.push(nom);
      const r = reponses.shift() ?? { data: null, error: { message: "plus de réponse prévue" } };
      if (r.jamais) return new Promise(() => undefined);
      if (r.leve) return Promise.reject(new Error("connexion coupée"));
      return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
    },
    from: () => {
      let ligne: Record<string, unknown> | null = null;
      let valeurs: Record<string, unknown> | null = null;
      let compte = false;
      let siPasPris = false;
      const b = {
        select: (_c?: string, o?: { count?: string }) => ((compte = Boolean(o?.count)), b),
        update: (v: Record<string, unknown>) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (k === "id" && (ligne = v === LOT ? lot : v === COLLECTE ? collecte : null), b),
        in: () => b,
        gt: () => b,
        // « payload->notes_par » nul : relu au moment d'écrire (comme la base).
        is: (k: string) => ((siPasPris = k === "payload->notes_par"), b),
        maybeSingle: async () => ({ data: ligne ? { ...ligne } : null, error: null }),
        then: (ok: (x: unknown) => unknown) => {
          if (compte) return Promise.resolve({ count: restantes, error: null }).then(ok);
          const condition = !siPasPris || !(ligne?.payload as Record<string, unknown>)?.notes_par;
          if (valeurs && ligne && condition) Object.assign(ligne, valeurs);
          return Promise.resolve({ data: valeurs && ligne && condition ? [{ id: ligne.id }] : [], error: null }).then(ok);
        },
      };
      return b;
    },
  } as never;
  return { client, appels, lot, collecte };
}

const ok = (ecarts: number, repare = ecarts > 0, paires = 12_540): Reponse => ({ data: { ecarts, repare, paires } });
const sansBruit = async <T>(f: () => Promise<T>) => {
  const [e, w] = [console.error, console.warn];
  const journal: unknown[][] = [];
  console.error = (...x: unknown[]) => void journal.push(["error", ...x]);
  console.warn = (...x: unknown[]) => void journal.push(["warn", ...x]);
  try {
    return { r: await f(), journal };
  } finally {
    [console.error, console.warn] = [e, w];
  }
};
const lancer = (b: ReturnType<typeof base>, delaiMs?: number) => sansBruit(() => controlerLesNotesDuLot(b.client, { collecte: COLLECTE, lot: LOT }, delaiMs ? { delaiMs } : {}));

test("0 écart : un seul appel, gardé dans le résultat de la collecte (ce qu'elle a collecté reste), rien au journal", async () => {
  const b = base({ reponses: [ok(0)] });
  const { r, journal } = await lancer(b);
  assert.deepEqual(r, { etat: "sans_ecart", paires: 12_540 });
  assert.deepEqual(b.appels, ["notes_verifier"]);
  assert.deepEqual(b.collecte.result, { summaries: [{ source: "vd" }], analysis: null, notes: { etat: "sans_ecart", paires: 12_540 } });
  assert.equal((b.lot.payload as Record<string, unknown>).notes_par, COLLECTE, "la marque du lot");
  assert.deepEqual(journal, []);
});

test("des écarts réparés : un second appel confirme 0 écart ; le nombre seulement au journal", async () => {
  const b = base({ reponses: [ok(7, true), ok(0, false)] });
  const { r, journal } = await lancer(b);
  assert.deepEqual(r, { etat: "repare", ecarts: 7, paires: 12_540 });
  assert.deepEqual(b.appels, ["notes_verifier", "notes_verifier"]);
  assert.deepEqual((b.collecte.result as Record<string, unknown>).notes, r);
  assert.deepEqual(journal, [["warn", "Notes du matin : écarts trouvés et réparés (confirmé)", { ecarts: 7 }]]);
});

test("« repare » n'est pas une preuve : écarts restants à la confirmation, ou confirmation impossible, se disent", async () => {
  const restants = await lancer(base({ reponses: [ok(7, true), ok(2, true)] }));
  assert.deepEqual(restants.r, { etat: "ecarts_restants", ecarts: 7, restants: 2, paires: 12_540 });
  assert.equal(restants.journal[0][0], "error");
  const confirmation = await lancer(base({ reponses: [ok(7, true), { error: { message: "le recalcul a échoué", code: "P0001" } }] }));
  assert.deepEqual(confirmation.r, { etat: "impossible", raison: "erreur", detail: "le recalcul a échoué", ecarts: 7 });
});

test("l'appel qui échoue (la base lève, la connexion tombe, une réponse illisible) : contrôle impossible, jamais « 0 écart »", async () => {
  for (const [nom, reponse] of [
    ["erreur de la base", { error: { message: "recalcul impossible", code: "P0001" } }],
    ["connexion coupée", { leve: true }],
    ["réponse illisible", { data: { ecarts: "?" } }],
  ] as const) {
    const b = base({ reponses: [reponse as Reponse] });
    const { r, journal } = await lancer(b);
    assert.equal(r?.etat, "impossible", nom);
    assert.equal((r as Extract<ControleDesNotes, { etat: "impossible" }>).raison, "erreur", nom);
    assert.deepEqual(((b.collecte.result as Record<string, unknown>).notes as { etat: string }).etat, "impossible", `${nom} : gardé`);
    assert.equal(journal[0][0], "error", nom);
    assert.equal(b.appels.length, 1, `${nom} : pas de second appel`);
  }
});

test("l'appel trop long : la tâche n'attend pas au-delà du délai, contrôle impossible (délai), noté", async () => {
  const b = base({ reponses: [{ jamais: true }] });
  const debut = Date.now();
  const { r } = await lancer(b, 30);
  assert.ok(Date.now() - debut < 2_000);
  assert.deepEqual(r, { etat: "impossible", raison: "delai", detail: "pas de réponse en 0 s" });
  assert.equal(((b.collecte.result as Record<string, unknown>).notes as { raison: string }).raison, "delai");
});

test("une fois par lot : pas la dernière collecte, ou le lot déjà pris par une autre : aucun appel ; deux ensemble : un seul", async () => {
  const pasFinie = base({ restantes: 2, reponses: [ok(0)] });
  assert.equal((await lancer(pasFinie)).r, null);
  assert.deepEqual(pasFinie.appels, []);
  const pris = base({ notesPar: "33333333-3333-4333-8333-333333333333", reponses: [ok(0)] });
  assert.equal((await lancer(pris)).r, null);
  assert.deepEqual(pris.appels, []);
  const ensemble = base({ reponses: [ok(0), ok(0)] });
  const [a, c] = await Promise.all([lancer(ensemble), lancer(ensemble)]);
  assert.equal([a.r, c.r].filter(Boolean).length, 1);
  assert.deepEqual(ensemble.appels, ["notes_verifier"]);
});

test("lecture et issues, module pur", async () => {
  assert.deepEqual(lireReponse({ ecarts: 0, repare: false, paires: 3 }), { ecarts: 0, repare: false, paires: 3 });
  assert.equal((lireReponse(null) as { etat: string }).etat, "impossible");
  assert.equal((lireReponse({ ecarts: -1, repare: false, paires: 3 }) as { etat: string }).etat, "impossible");
  const suite = [ok(4, true).data, ok(0).data];
  assert.deepEqual(await controler(async () => lireReponse(suite.shift())), { etat: "repare", ecarts: 4, paires: 12_540 });
});

test("branché à la fin de chaque collecte d'un lot (tâche du matin et « Lancer la collecte »), après l'alerte, jamais sur un écran", () => {
  const run = readFileSync("src/jobs/run.ts", "utf8");
  const fin = run.slice(run.indexOf('if (job.type === "collect" && daily) {'));
  assert.ok(fin.indexOf("alertNewProjects(") < fin.indexOf("controlerLesNotesDuLot)(supabase, { collecte: jobId, lot: daily })"));
  // La seule lecture de notes_verifier du code : ce module (clé de service, jamais une page ni une action d'écran).
  const ou = execSync("grep -rl notes_verifier src netlify --include=*.ts --include=*.tsx --include=*.mts || true", { encoding: "utf8" })
    .split("\n")
    .filter((f) => f && !f.includes(".test.") && !f.endsWith("database.types.ts"));
  assert.deepEqual(ou, ["src/jobs/notes-du-matin.ts"]);
});
