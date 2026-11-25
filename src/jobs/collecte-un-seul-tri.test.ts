import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { COLLECTE_VIVANTE_MS, executeJob, TRI_PAR_UNE_AUTRE_COLLECTE, uneAutreCollecteTrie } from "./run";

// Deux collectes de la même source en même temps (« Lancer la collecte » pendant celle du matin) : un seul tri, jamais payé
// deux fois ; le matin est toujours trié. Faux client, collecte et tri en doublures : aucune source, aucune IA.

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

async function lancer(moi: Record<string, unknown>, autres: Record<string, unknown>[]) {
  const c = clientLot({ jobs: [{ ...moi, status: "queued", started_at: null }, ...autres] });
  let tris = 0;
  let lectures = 0;
  const deps: Partial<Deps> = {
    maintenant: () => M,
    collecter: (async () => (lectures++, [])) as unknown as Deps["collecter"],
    trier: (async () => (tris++, { analyzed: 0 })) as unknown as Deps["trier"],
  };
  await executeJob(String(moi.id), { supabase: c as never, ...deps });
  const ligne = c.tables.jobs.find((j) => j.id === moi.id)!;
  return { tris, lectures, ligne, result: ligne.result as Record<string, unknown> };
}

test("collecte à la demande pendant celle du matin, même source : elle collecte, ne trie pas, et le dit", async () => {
  const r = await lancer(collecte("b", { created_at: il(10_000), payload: { sources: ["vd-camac"], daily: "lot-a-la-main" } }), [collecte("a", { payload: { sources: ["vd-camac"], daily: "lot-du-matin", matin: true } })]);
  assert.equal(r.lectures, 1);
  assert.equal(r.tris, 0);
  assert.equal(r.ligne.status, "done");
  assert.equal(r.result.triSaute, TRI_PAR_UNE_AUTRE_COLLECTE);
  assert.equal(r.result.analysis, null);
});

test("la collecte du matin trie toujours, même si une collecte à la demande plus ancienne tourne", async () => {
  const r = await lancer(collecte("b", { created_at: il(10_000), payload: { sources: ["vd-camac"], daily: "lot-du-matin", matin: true } }), [collecte("a", { created_at: il(300_000) })]);
  assert.equal(r.tris, 1);
  assert.equal(r.result.triSaute, undefined);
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
