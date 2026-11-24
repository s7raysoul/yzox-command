import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  controleAReprendre,
  controler,
  controlerLesNotesDuLot,
  controlerParTranches,
  lireReponse,
  nombreDeTranches,
  PAIRES_PAR_TRANCHE,
  TEMPS_DE_LA_TACHE_PASSE,
  TEMPS_MIN_DU_CONTROLE_MS,
  TRANCHES_MIN,
  type ControleDesNotes,
} from "./notes-du-matin";

// Le contrôle des notes à la fin du lot (notes_verifier_tranche, repli sur notes_verifier) : fausse base en mémoire, aucune
// vraie fonction appelée, rien écrit nulle part. Les réponses de la base sont données par une fonction (nom, tranche).

const LOT = "11111111-1111-4111-8111-111111111111";
const COLLECTE = "22222222-2222-4222-8222-222222222222";
type Reponse = { data?: unknown; error?: { message: string; code?: string } | null; jamais?: boolean; leve?: boolean; apresMs?: number };
type Repondre = (nom: string, tranche: number | null, fois: number) => Reponse;

/** Une tranche sans écart, de 1 000 paires. */
const ok = (ecarts: number, repare = ecarts > 0, paires = 1_000): Reponse => ({ data: { ecarts, repare, paires } });
const ABSENTE: Reponse = { error: { message: "Could not find the function public.notes_verifier_tranche", code: "PGRST202" } };

function base({
  restantes = 0,
  notesPar = null as string | null,
  paires = 2_000 as number | null,
  compteEnErreur = false,
  repondre = (() => ok(0)) as Repondre,
} = {}) {
  const lot: Record<string, unknown> = { id: LOT, payload: { matin: true, ...(notesPar ? { notes_par: notesPar } : {}) } };
  const collecte: Record<string, unknown> = { id: COLLECTE, result: { summaries: [{ source: "vd" }], analysis: null } };
  /** Chaque appel de fonction : « notes_verifier » ou « t3/12 » (la tranche 3 sur 12). */
  const appels: string[] = [];
  const fois = new Map<string, number>();
  let enCours = 0;
  let auPlus = 0;
  const client = {
    rpc: (nom: string, args?: { p_tranche: number; p_tranches: number }) => {
      const cle = args ? `t${args.p_tranche}/${args.p_tranches}` : nom;
      appels.push(cle);
      const n = (fois.get(cle) ?? 0) + 1;
      fois.set(cle, n);
      const r = repondre(nom, args ? args.p_tranche : null, n);
      if (r.jamais) return new Promise(() => undefined);
      enCours += 1;
      auPlus = Math.max(auPlus, enCours);
      const fin = <T>(v: () => T) =>
        new Promise<T>((res, rej) =>
          setTimeout(() => {
            enCours -= 1;
            try {
              res(v());
            } catch (e) {
              rej(e);
            }
          }, r.apresMs ?? 1),
        );
      return fin(() => {
        if (r.leve) throw new Error("connexion coupée");
        return { data: r.data ?? null, error: r.error ?? null };
      });
    },
    from: (table: string) => {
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
          if (compte && table === "notes_des_paires")
            return Promise.resolve(compteEnErreur ? { count: null, error: { message: "table illisible" } } : { count: paires, error: null }).then(ok);
          if (compte) return Promise.resolve({ count: restantes, error: null }).then(ok);
          const condition = !siPasPris || !(ligne?.payload as Record<string, unknown>)?.notes_par;
          if (valeurs && ligne && condition) Object.assign(ligne, valeurs);
          return Promise.resolve({ data: valeurs && ligne && condition ? [{ id: ligne.id }] : [], error: null }).then(ok);
        },
      };
      return b;
    },
  } as never;
  return { client, appels, lot, collecte, auPlus: () => auPlus };
}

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
const lancer = (b: ReturnType<typeof base>, { delaiMs, pauses }: { delaiMs?: number; pauses?: number[] } = {}) =>
  sansBruit(() =>
    controlerLesNotesDuLot(b.client, { collecte: COLLECTE, lot: LOT }, { ...(delaiMs ? { delaiMs } : {}), pauseMs: 7, attendre: async (ms) => void pauses?.push(ms) }),
  );
const toutes = (n: number) => Array.from({ length: n }, (_, i) => `t${i}/${n}`);
const notesGardees = (b: ReturnType<typeof base>) => (b.collecte.result as Record<string, unknown>).notes;

test("le nombre de tranches : environ 600 paires chacune, jamais moins de 12", () => {
  assert.equal(PAIRES_PAR_TRANCHE, 600);
  assert.equal(TRANCHES_MIN, 12);
  assert.equal(nombreDeTranches(0), 12);
  assert.equal(nombreDeTranches(2_000), 12);
  assert.equal(nombreDeTranches(7_200), 12);
  assert.equal(nombreDeTranches(7_201), 13);
  assert.equal(nombreDeTranches(13_615), 23, "la production du 19.11.2026");
  assert.equal(nombreDeTranches(30_000), 50);
});

test("toutes les tranches sans écart : chacune une fois, dans l'ordre, une pause entre deux, les paires additionnées, rien au journal", async () => {
  const b = base({ paires: 13_615 });
  const pauses: number[] = [];
  const { r, journal } = await lancer(b, { pauses });
  assert.deepEqual(r, { etat: "sans_ecart", paires: 23_000, tranches: 23 });
  assert.deepEqual(b.appels, toutes(23));
  assert.deepEqual(pauses, Array(22).fill(7), "une pause avant chaque appel sauf le premier");
  assert.deepEqual(b.collecte.result, { summaries: [{ source: "vd" }], analysis: null, notes: r });
  assert.equal((b.lot.payload as Record<string, unknown>).notes_par, COLLECTE, "la marque du lot");
  assert.deepEqual(journal, []);
});

test("jamais deux appels en même temps : chaque tranche attend la réponse de la précédente", async () => {
  const b = base({ repondre: (_n, t, fois) => ((t === 4 || t === 9) && fois === 1 ? { ...ok(2, true), apresMs: 5 } : ok(0)) });
  const { r } = await lancer(b);
  assert.equal(r?.etat, "repare");
  assert.equal(b.appels.length, 14, "douze tranches et deux confirmations");
  assert.equal(b.auPlus(), 1);
});

test("une tranche en écart : réparée par la base, puis rappelée seule pour confirmer ; le nombre seulement au journal", async () => {
  const b = base({ repondre: (_n, t, fois) => (t === 5 ? (fois === 1 ? ok(7, true, 1_010) : ok(0, false, 1_003)) : ok(0)) });
  const { r, journal } = await lancer(b);
  assert.deepEqual(r, { etat: "repare", ecarts: 7, paires: 12_003, tranches: 12, reparees: 1 });
  assert.deepEqual(b.appels, [...toutes(12), "t5/12"], "seule la tranche réparée est rappelée");
  assert.deepEqual(notesGardees(b), r);
  assert.deepEqual(journal, [["warn", "Notes du matin : écarts trouvés et réparés (confirmé)", { ecarts: 7, tranches: 12 }]]);
});

test("« repare » n'est pas une preuve : écarts restants à la confirmation, ou confirmation impossible, se disent", async () => {
  const restants = await lancer(base({ repondre: (_n, t, fois) => (t === 2 ? ok(fois === 1 ? 7 : 2, true) : t === 8 ? ok(fois === 1 ? 1 : 0) : ok(0)) }));
  assert.deepEqual(restants.r, { etat: "ecarts_restants", ecarts: 8, restants: 2, paires: 12_000, tranches: 12, reparees: 2 });
  assert.equal(restants.journal[0][0], "error");

  const b = base({ repondre: (_n, t, fois) => (t === 2 ? (fois === 1 ? ok(7, true) : { error: { message: "le recalcul a échoué", code: "P0001" } }) : t === 8 ? ok(1) : ok(0)) });
  const confirmation = await lancer(b);
  assert.deepEqual(confirmation.r, {
    etat: "impossible",
    raison: "erreur",
    detail: "le recalcul a échoué",
    ecarts: 8,
    etape: "confirmation",
    tranche: 2,
    tranches: 12,
    passees: 12,
    confirmees: 0,
    a_confirmer: 2,
  });
  assert.deepEqual(b.appels, [...toutes(12), "t2/12"], "arrêt à la première confirmation qui échoue");
});

test("une tranche qui échoue (la base lève, la connexion tombe, une réponse illisible) : tout le contrôle est impossible, jamais « 0 écart »", async () => {
  for (const [nom, reponse] of [
    ["erreur de la base", { error: { message: "canceling statement due to statement timeout", code: "57014" } }],
    ["connexion coupée", { leve: true }],
    ["réponse illisible", { data: { ecarts: "?" } }],
  ] as const) {
    const b = base({ repondre: (_n, t) => (t === 6 ? (reponse as Reponse) : t === 1 ? ok(3, true) : ok(0)) });
    const { r, journal } = await lancer(b);
    assert.equal(r?.etat, "impossible", nom);
    const i = r as Extract<ControleDesNotes, { etat: "impossible" }>;
    assert.equal(i.raison, "erreur", nom);
    assert.deepEqual([i.etape, i.tranche, i.tranches, i.passees, i.ecarts_avant_arret, i.ecarts], ["controle", 6, 12, 6, 3, undefined], `${nom} : où il s'est arrêté`);
    assert.equal((notesGardees(b) as { etat: string }).etat, "impossible", `${nom} : gardé`);
    assert.equal(journal[0][0], "error", nom);
    assert.equal(journal[0][1], "Notes du matin : contrôle impossible", nom);
    assert.deepEqual(b.appels, toutes(12).slice(0, 7), `${nom} : arrêt à la tranche qui échoue, aucune confirmation`);
  }
});

test("une tranche trop longue : la tâche n'attend pas au-delà du délai, contrôle impossible (délai), avec la tranche", async () => {
  const b = base({ repondre: (_n, t) => (t === 3 ? { jamais: true } : ok(0)) });
  const debut = Date.now();
  const { r } = await lancer(b, { delaiMs: 30 });
  assert.ok(Date.now() - debut < 2_000);
  assert.deepEqual(r, { etat: "impossible", raison: "delai", detail: "pas de réponse en 0 s", etape: "controle", tranche: 3, tranches: 12, passees: 3 });
  assert.equal((notesGardees(b) as { raison: string }).raison, "delai");
  assert.deepEqual(b.appels, toutes(12).slice(0, 4));
});

test("le nombre de paires illisible : contrôle impossible, aucune tranche appelée", async () => {
  const b = base({ compteEnErreur: true });
  const { r } = await lancer(b);
  assert.deepEqual(r, { etat: "impossible", raison: "erreur", detail: "nombre de paires illisible : table illisible", etape: "controle", passees: 0 });
  assert.deepEqual(b.appels, []);
});

test("la base n'a pas encore la fonction par tranches (PGRST202) : repli sur l'ancienne comparaison entière, et le résultat le dit", async () => {
  const sans = base({ repondre: (nom) => (nom === "notes_verifier_tranche" ? ABSENTE : ok(0, false, 12_540)) });
  const { r } = await lancer(sans);
  assert.deepEqual(r, { etat: "sans_ecart", paires: 12_540, repli: true });
  assert.deepEqual(sans.appels, ["t0/12", "notes_verifier"]);

  const repare = base({ repondre: (nom, _t, fois) => (nom === "notes_verifier_tranche" ? ABSENTE : fois === 1 ? ok(7, true, 12_540) : ok(0, false, 12_540)) });
  assert.deepEqual((await lancer(repare)).r, { etat: "repare", ecarts: 7, paires: 12_540, repli: true });
  assert.deepEqual(repare.appels, ["t0/12", "notes_verifier", "notes_verifier"]);

  // Telle qu'en production le 19.11.2026 : l'ancienne fonction coupée à 8 s.
  const coupee = base({ repondre: (nom) => (nom === "notes_verifier_tranche" ? ABSENTE : { error: { message: "canceling statement due to statement timeout", code: "57014" } }) });
  assert.deepEqual((await lancer(coupee)).r, { etat: "impossible", raison: "erreur", detail: "canceling statement due to statement timeout", repli: true });
});

test("la fonction par tranches qui disparaît après une première tranche lue : une erreur, pas un repli", async () => {
  const b = base({ repondre: (_n, t) => (t === 2 ? ABSENTE : ok(0)) });
  const { r } = await lancer(b);
  assert.equal(r?.etat, "impossible");
  assert.equal((r as { tranche?: number }).tranche, 2);
  assert.ok(!b.appels.includes("notes_verifier"));
});

test("une fois par lot : pas la dernière collecte, ou le lot déjà pris par une autre : aucun appel ; deux ensemble : un seul contrôle", async () => {
  const pasFinie = base({ restantes: 2 });
  assert.equal((await lancer(pasFinie)).r, null);
  assert.deepEqual(pasFinie.appels, []);
  const pris = base({ notesPar: "33333333-3333-4333-8333-333333333333" });
  assert.equal((await lancer(pris)).r, null);
  assert.deepEqual(pris.appels, []);
  const ensemble = base();
  const [a, c] = await Promise.all([lancer(ensemble), lancer(ensemble)]);
  assert.equal([a.r, c.r].filter(Boolean).length, 1);
  assert.deepEqual(ensemble.appels, toutes(12));
});

test("lecture et issues, module pur", async () => {
  assert.deepEqual(lireReponse({ ecarts: 0, repare: false, paires: 3 }), { ecarts: 0, repare: false, paires: 3 });
  assert.equal((lireReponse(null) as { etat: string }).etat, "impossible");
  assert.equal((lireReponse({ ecarts: -1, repare: false, paires: 3 }) as { etat: string }).etat, "impossible");
  const suite = [ok(4, true).data, ok(0).data];
  assert.deepEqual(await controler(async () => lireReponse(suite.shift())), { etat: "repare", ecarts: 4, paires: 1_000 });
  // Par tranches : « absente » seulement à la toute première tranche.
  assert.deepEqual(await controlerParTranches(async () => ({ etat: "absente" }), 12, async () => undefined), { etat: "absente" });
});

test("branché à la fin de chaque collecte d'un lot (tâche du matin et « Lancer la collecte »), après l'alerte, jamais sur un écran", () => {
  const run = readFileSync("src/jobs/run.ts", "utf8");
  const fin = run.slice(run.indexOf('if (job.type === "collect" && daily) {'));
  assert.ok(fin.indexOf("alertNewProjects(") < fin.indexOf("controlerLesNotesDuLot)(supabase, { collecte: jobId, lot: daily }"));
  // Les seuls appels de notes_verifier et notes_verifier_tranche du code : ce module (clé de service, jamais une page ni une
  // action d'écran).
  const ou = execSync("grep -rl notes_verifier src netlify --include=*.ts --include=*.tsx --include=*.mts || true", { encoding: "utf8" })
    .split("\n")
    // file-lectures.ts ne fait que nommer ces fonctions (la liste de la file commune de la base), sans les appeler.
    .filter((f) => f && !f.includes(".test.") && !f.endsWith("database.types.ts") && f !== "src/lib/supabase/file-lectures.ts");
  assert.deepEqual(ou, ["src/jobs/notes-du-matin.ts"]);
});

test("heure de fin passée ou trop proche (la tâche de collecte arrive au bout de son temps) : ni appel ni marque, le filet du matin le fera", async () => {
  for (const fin of [Date.now() - 1, Date.now() + TEMPS_MIN_DU_CONTROLE_MS - 1_000]) {
    const b = base({ paires: 13_615 });
    const { r, journal } = await sansBruit(() => controlerLesNotesDuLot(b.client, { collecte: COLLECTE, lot: LOT }, { pauseMs: 7, attendre: async () => {}, fin }));
    assert.equal(r, null);
    assert.deepEqual(b.appels, []);
    assert.equal((b.lot.payload as Record<string, unknown>).notes_par, undefined, "pas de marque : le filet trouve le lot sans contrôle");
    assert.equal(notesGardees(b), undefined);
    assert.match(String(journal[0]?.[1]), /contrôle non lancé \(repris par le filet du matin ou à la collecte suivante\)/);
  }
});

test("la marque porte son heure (notes_le) : le filet sait si un contrôle sans résultat peut encore tourner", async () => {
  const b = base();
  await lancer(b);
  const p = b.lot.payload as Record<string, unknown>;
  assert.equal(p.notes_par, COLLECTE);
  assert.ok(Number.isFinite(Date.parse(String(p.notes_le))));
  assert.equal(p.notes_reprise, undefined);
});

test("un contrôle à reprendre : seulement « impossible » faute de temps, jamais une erreur de la base ni une issue sûre", () => {
  assert.equal(controleAReprendre({ etat: "impossible", raison: "delai", detail: TEMPS_DE_LA_TACHE_PASSE }), true);
  assert.equal(controleAReprendre({ etat: "impossible", raison: "delai", detail: "pas de réponse en 30 s" }), true);
  assert.equal(controleAReprendre({ etat: "impossible", raison: "erreur", detail: "connexion coupée" }), false);
  assert.equal(controleAReprendre({ etat: "sans_ecart", paires: 3 }), false);
  assert.equal(controleAReprendre(undefined), false);
});

test("heure de fin atteinte en route : la tranche suivante ne part pas, le contrôle s'arrête là et le dit", async () => {
  let t = 0;
  const b = base({ paires: 13_615 });
  // Chaque pause avance la fausse horloge de 100 ms ; la fin tombe avant la quatrième tranche.
  const { r } = await sansBruit(() =>
    controlerLesNotesDuLot(b.client, { collecte: COLLECTE, lot: LOT }, { pauseMs: 7, attendre: async () => void (t += 100), maintenant: () => t, fin: 250, tempsMinMs: 0 }),
  );
  assert.deepEqual(b.appels, ["t0/23", "t1/23", "t2/23"]);
  assert.equal((r as { etat: string }).etat, "impossible");
  assert.equal((r as { detail: string }).detail, TEMPS_DE_LA_TACHE_PASSE);
  assert.equal((r as { tranche: number }).tranche, 3);
});
