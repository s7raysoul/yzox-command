import assert from "node:assert/strict";
import { test } from "node:test";
import { gestesDuJour, type LigneDuJour } from "./gestes-du-jour";

// Le compteur des décisions du jour : un par geste, jamais une annulation, jamais une mise de côté en bloc.

const MINUIT = "2026-11-14T23:00:00.000Z";
const l = (company_id: string | null, geste: string, decided_at: string, extra: Partial<LigneDuJour> = {}): LigneDuJour => ({
  company_id,
  decision: "garder",
  reason: null,
  geste,
  decided_at,
  origine: "entreprise",
  liasse: null,
  ...extra,
});

test("un geste pour deux entreprises compte une fois ; dans l'ordre de l'heure", () => {
  const lignes = [l("b", "g2", "2026-11-15T09:00:00Z", { decision: "ecarter", reason: "trop_loin" }), l("a", "g1", "2026-11-15T08:00:00Z"), l("b", "g1", "2026-11-15T08:00:00Z")];
  assert.deepEqual(gestesDuJour(lignes, MINUIT, null).map((g) => [g.geste, g.decision]), [
    ["g1", "garder"],
    ["g2", "ecarter"],
  ]);
});

test("une entreprise choisie : seulement les gestes qui ont décidé pour elle", () => {
  const lignes = [l("a", "g1", "2026-11-15T08:00:00Z"), l("b", "g2", "2026-11-15T09:00:00Z")];
  assert.deepEqual(gestesDuJour(lignes, MINUIT, "b").map((g) => g.geste), ["g2"]);
});

test("ni mise de côté en bloc, ni ancien Tri, ni hier ; un geste annulé n'a plus de ligne : il ne compte pas", () => {
  const lignes = [
    l("a", "v", "2026-11-15T08:00:00Z", { liasse: "v", decision: "plus_tard" }),
    l(null, "ancien", "2026-11-15T08:00:00Z", { origine: "ancien_tri" }),
    l("a", "hier", "2026-11-14T20:00:00Z"),
  ];
  assert.deepEqual(gestesDuJour(lignes, MINUIT, null), []);
  // A garde (g1) puis écarte (g2) ; « Annuler » de g2 remet la ligne de g1 : il reste un geste, l'annulation ne compte pas.
  assert.deepEqual(gestesDuJour([l("a", "g1", "2026-11-15T08:00:00Z")], MINUIT, null).length, 1);
});
