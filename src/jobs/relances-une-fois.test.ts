import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { executeJob, RELANCES_DEJA_EN_COURS, RELANCES_EN_COURS_MS, uneAutrePreparationDesRelances } from "./run";

// Deux préparations des relances en même temps (la tâche du matin et un appui dans les Réglages) : une seule rédige. Faux
// client, aucune base, aucune rédaction.

const M = Date.parse("2026-11-18T06:20:00Z");
const tache = (id: string, created_at: string, plus: Record<string, unknown> = {}) => ({ id, type: "followups", status: "queued", created_at, started_at: null, created_by: null, payload: {}, ...plus });

test("la plus ancienne en file ou en cours garde la main ; une tâche restée « en cours » depuis plus d'un quart d'heure, non", async () => {
  const moi = { id: "b", created_at: "2026-11-18T06:15:00Z" };
  const avec = (...jobs: Record<string, unknown>[]) => uneAutrePreparationDesRelances(clientLot({ jobs }) as never, moi, M);
  assert.equal(await avec(tache("a", "2026-11-18T06:14:00Z", { status: "running", started_at: "2026-11-18T06:14:01Z" })), true);
  assert.equal(await avec(tache("a", "2026-11-18T06:14:00Z")), true, "en file, pas encore prise : elle passe d'abord");
  assert.equal(await avec(tache("c", "2026-11-18T06:16:00Z", { status: "running", started_at: "2026-11-18T06:16:01Z" })), false, "plus récente : c'est elle qui s'arrête");
  assert.equal(await avec(tache("a", "2026-11-18T06:15:00Z")), true, "même instant : le plus petit identifiant");
  assert.equal(await avec(tache("a", "2026-11-18T06:00:00Z", { status: "done" })), false, "finie");
  const vieille = new Date(M - RELANCES_EN_COURS_MS - 1).toISOString();
  assert.equal(await avec(tache("a", vieille, { status: "running", started_at: vieille })), false, "coupée il y a longtemps : ne bloque pas");
  assert.equal(await avec(tache("x", "2026-11-18T06:14:00Z", { type: "draft" })), false, "une autre sorte de tâche ne compte pas");
});

test("la seconde préparation s'arrête sans rien rédiger, et le dit dans son résultat", async () => {
  const c = clientLot({ jobs: [tache("a", "2026-11-18T06:14:00Z", { status: "running", started_at: "2026-11-18T06:14:01Z" }), tache("b", "2026-11-18T06:15:00Z")] });
  await executeJob("b", { supabase: c as never, maintenant: () => M });
  const b = c.tables.jobs.find((j) => j.id === "b")!;
  assert.deepEqual([b.status, b.result], ["done", { skipped: RELANCES_DEJA_EN_COURS }]);
  assert.equal(c.tables.follow_ups, undefined, "aucune relance lue ni écrite");
});
