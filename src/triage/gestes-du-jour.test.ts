import assert from "node:assert/strict";
import { test } from "node:test";
import { lireGestes, lireGestesDuJour } from "./gestes-du-jour";

// Le compteur des décisions du jour : la fonction tri_gestes_du_jour (un geste par ligne), son compte exact, et ses erreurs.

const ligne = (geste: string, decision = "garder", reason: string | null = null) => ({ geste, decision, reason, decided_at: "2026-11-16T08:00:00+00:00" });

test("le nombre est le compte exact de la base, même au-delà des 1 000 lignes que l'API rend", () => {
  const mille = Array.from({ length: 1000 }, (_, i) => ligne(`g${i}`));
  const r = lireGestes(mille, 1304);
  assert.equal(r.total, 1304);
  assert.equal(r.gestes.length, 1000);
  assert.equal(lireGestes([ligne("g1"), ligne("g2", "ecarter", "trop_loin")], null).total, 2, "sans compte : les lignes");
  assert.deepEqual(lireGestes([ligne("g2", "ecarter", "trop_loin")], 1).gestes[0], { geste: "g2", decision: "ecarter", reason: "trop_loin", decidedAt: "2026-11-16T08:00:00+00:00" });
});

test("tri_gestes_du_jour : le jour, l'entreprise et le compte exact sont demandés ; une erreur lève (jamais « 0 »)", async () => {
  const appels: unknown[] = [];
  const client = (reponse: { data: unknown; error: { message: string } | null; count: number | null }) =>
    ({ rpc: async (...args: unknown[]) => (appels.push(args), reponse) }) as never;
  const r = await lireGestesDuJour(client({ data: [ligne("g1")], error: null, count: 1 }), "2026-11-16", "a");
  assert.equal(r.total, 1);
  assert.deepEqual(appels[0], ["tri_gestes_du_jour", { p_jour: "2026-11-16", p_entreprise: "a" }, { count: "exact" }]);
  await lireGestesDuJour(client({ data: [], error: null, count: 0 }), "2026-11-16", null);
  assert.deepEqual(appels[1], ["tri_gestes_du_jour", { p_jour: "2026-11-16" }, { count: "exact" }]);
  await assert.rejects(lireGestesDuJour(client({ data: null, error: { message: "panne" }, count: null }), "2026-11-16", null), /décisions du jour impossible/);
});
