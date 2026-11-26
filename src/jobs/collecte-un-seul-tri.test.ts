import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzePending } from "@/analysis/analyze";
import { avis, fausseBase, fausseIA } from "@/analysis/tri-essai";
import { clientLot } from "@/offers/client-lot-essai";
import { DERNIER_TRI_MS } from "./budget-collecte";
import { COLLECTE_VIVANTE_MS, executeJob, TRI_PAR_UNE_AUTRE_COLLECTE, uneAutreCollecteTrie } from "./run";

// Deux collectes de la même source en même temps (« Lancer la collecte » pendant celle du matin) : aucun avis trié ni payé deux
// fois ; le matin est toujours trié. Avec la réservation des avis (analyse_reserver), les deux trient et se partagent les avis ;
// sans elle (la base pas encore à jour : ancien chemin), la collecte à la demande cède le tri. Faux client des tâches, fausse
// base du tri, collecte et IA en doublures : aucune source, aucune IA.

type Deps = NonNullable<Parameters<typeof executeJob>[1]>;
const M = Date.parse("2026-11-25T06:05:00Z");
const il = (ms: number) => new Date(M - ms).toISOString();
const collecte = (id: string, plus: Record<string, unknown> = {}) => ({
  id,
  type: "collect",
  status: "running",
  created_at: il(120_000),
  started_at: il(119_000),
  created_by: null,
  payload: { sources: ["vd-camac"] },
  ...plus,
});

const ABSENTE = { code: "PGRST202", message: "Could not find the function public.analyse_reserver(p_limite, p_sources, p_tache) in the schema cache" };

/** Une collecte « moi », parmi d'autres tâches ; son tri passe par le vrai analyzePending, sur la fausse base `base`. */
async function lancer(moi: Record<string, unknown>, autres: Record<string, unknown>[], base = fausseBase(avis(30))) {
  const c = clientLot({ jobs: [{ ...moi, status: "queued", started_at: null }, ...autres] });
  const ia = fausseIA();
  let lectures = 0;
  // L'horloge du tri : elle n'avance que pendant les attentes (aucune vraie attente).
  let t = M;
  const attentes: number[] = [];
  const deps: Partial<Deps> = {
    maintenant: () => M,
    collecter: (async () => (lectures++, [])) as unknown as Deps["collecter"],
    trier: (o) =>
      analyzePending(o, { supabase: base.client as never, analyser: ia.analyser, maintenant: () => t, attendre: async (ms) => void (attentes.push(ms), (t += ms)) }),
  };
  const avant = console.warn;
  console.warn = () => {};
  try {
    await executeJob(String(moi.id), { supabase: c as never, ...deps });
  } finally {
    console.warn = avant;
  }
  const ligne = c.tables.jobs.find((j) => j.id === moi.id)!;
  return { envoyes: ia.envoyes, lectures, ligne, base, attentes, fin: t, result: ligne.result as Record<string, unknown> };
}

const aLaDemande = () => collecte("b", { created_at: il(10_000), payload: { sources: ["vd-camac"], daily: "lot-a-la-main" } });
const duMatin = () => collecte("a", { payload: { sources: ["vd-camac"], daily: "lot-du-matin", matin: true } });

test("avec la réservation : une collecte à la demande pendant celle du matin trie aussi, sous son identifiant, sans rien dire de plus", async () => {
  const r = await lancer(aLaDemande(), [duMatin()]);
  assert.equal(r.lectures, 1);
  assert.equal(r.ligne.status, "done");
  assert.equal(r.envoyes.length, 30, "elle trie ce que personne ne tient");
  assert.equal(r.result.triSaute, undefined);
  assert.equal((r.result.analysis as Record<string, unknown>).chemin, "reservation");
  const reserver = r.base.appels.filter((a) => a.nom === "analyse_reserver");
  assert.ok(reserver.every((a) => a.args.p_tache === "b" && JSON.stringify(a.args.p_sources) === '["vd-camac"]'), "la tâche réserve sous son identifiant, pour sa source");
});

test("avec la réservation : ce qu'une autre collecte tient n'est pas trié ici ; la collecte du matin l'attend jusqu'à l'heure, puis le dit", async () => {
  const base = fausseBase(avis(30));
  for (const p of avis(10)) base.reservations.set(p.id, "a");
  const r = await lancer(collecte("b", { created_at: il(10_000), payload: { sources: ["vd-camac"], daily: "lot-du-matin", matin: true } }), [collecte("a", { created_at: il(300_000) })], base);
  assert.deepEqual(r.envoyes, avis(30).slice(10).map((p) => p.id));
  assert.equal(r.result.triSaute, undefined);
  assert.ok(r.attentes.length > 0, "elle a attendu l'autre");
  assert.ok(r.fin < M + DERNIER_TRI_MS, "sans dépasser l'heure du dernier envoi");
  assert.equal(r.ligne.status, "done");
  assert.equal(r.result.partielle, true, "pas « complète » : l'alerte du lot le dira");
  assert.deepEqual(r.result.reste, ["tri : 10 avis sont encore en cours de tri par une autre collecte"]);
});

test("avec la réservation : une collecte à la demande hors d'un lot n'attend pas l'autre", async () => {
  const base = fausseBase(avis(30));
  for (const p of avis(10)) base.reservations.set(p.id, "a");
  const r = await lancer(collecte("b", { created_at: il(10_000), payload: { sources: ["vd-camac"] } }), [collecte("a", { created_at: il(300_000) })], base);
  assert.deepEqual([r.envoyes.length, r.attentes.length, r.result.partielle], [20, 0, undefined]);
});

test("ancien chemin (la base sans réservation) : la collecte à la demande cède à celle du matin, collecte, ne trie pas, et le dit", async () => {
  const r = await lancer(aLaDemande(), [duMatin()], fausseBase(avis(30), { toutes: ABSENTE }));
  assert.equal(r.lectures, 1);
  assert.equal(r.envoyes.length, 0);
  assert.equal(r.ligne.status, "done");
  assert.equal(r.result.triSaute, TRI_PAR_UNE_AUTRE_COLLECTE);
  assert.equal(r.result.analysis, null);
  assert.equal(r.result.partielle, undefined);
  assert.equal(r.base.lecturesDeLaVue.length, 0);
});

test("ancien chemin : la collecte du matin trie toujours, par la vue, même si une collecte à la demande plus ancienne tourne", async () => {
  const r = await lancer(collecte("b", { created_at: il(10_000), payload: { sources: ["vd-camac"], daily: "lot-du-matin", matin: true } }), [collecte("a", { created_at: il(300_000) })], fausseBase(avis(30), { toutes: ABSENTE }));
  assert.equal(r.envoyes.length, 30);
  assert.equal(r.result.triSaute, undefined);
  assert.equal((r.result.analysis as Record<string, unknown>).chemin, "ancien");
  assert.ok(r.base.lecturesDeLaVue.length >= 1);
});

test("deux collectes à la demande : la plus ancienne trie, la plus récente cède", async () => {
  const moi = { id: "b", created_at: il(10_000), sources: ["vd-camac"], matin: false };
  const avec = (...jobs: Record<string, unknown>[]) => uneAutreCollecteTrie(clientLot({ jobs }) as never, moi, M);
  assert.equal(await avec(collecte("a", { created_at: il(60_000) })), true, "plus ancienne : elle trie");
  assert.equal(await avec(collecte("a", { status: "queued", started_at: null, created_at: il(60_000) })), true, "en file : elle triera");
  assert.equal(await avec(collecte("c", { created_at: il(5_000) })), false, "plus récente : c'est elle qui cède");
  assert.equal(await avec(collecte("a", { created_at: il(10_000) })), true, "même instant : le plus petit identifiant");
});

test("seulement une autre collecte vivante de la même source retient le tri", async () => {
  const moi = { id: "b", created_at: il(10_000), sources: ["vd-camac"], matin: false };
  const avec = (...jobs: Record<string, unknown>[]) => uneAutreCollecteTrie(clientLot({ jobs }) as never, moi, M);
  assert.equal(await avec(collecte("a", { payload: { sources: ["ge-sitg"] } })), false, "autre source");
  assert.equal(await avec(collecte("a", { payload: {} })), true, "sans liste : toutes les sources");
  assert.equal(await avec(collecte("a", { status: "done" })), false, "finie");
  assert.equal(await avec(collecte("a", { created_at: il(COLLECTE_VIVANTE_MS + 5_000), started_at: il(COLLECTE_VIVANTE_MS + 1_000) })), false, "coupée il y a longtemps");
  assert.equal(await avec(collecte("a", { type: "daily" })), false, "un lot n'est pas une collecte");
  assert.equal(await uneAutreCollecteTrie(clientLot({ jobs: [collecte("a")] }) as never, { ...moi, matin: true }, M), false, "le matin ne cède jamais");
});
