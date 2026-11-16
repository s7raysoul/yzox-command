import assert from "node:assert/strict";
import { test } from "node:test";
import { echecsDesTaches } from "./echecs-du-matin";

// Les échecs du matin, dits dans les Réglages : un récapitulatif en erreur, une alerte pas partie et pas encore reprise.

const t = (type: string, extra: Record<string, unknown> = {}) => ({
  type,
  status: "done",
  error: null,
  result: null,
  payload: {},
  alerted_at: null,
  created_at: "2026-11-16T06:45:00Z",
  ...extra,
});

test("récapitulatif en erreur : son message ; un récapitulatif de test ne compte pas ; un succès plus récent efface l'échec", () => {
  const erreur = t("digest", { status: "error", error: "Lecture des nombres du matin impossible : panne" });
  assert.deepEqual(echecsDesTaches([erreur]).recap, { le: "2026-11-16T06:45:00Z", message: "Lecture des nombres du matin impossible : panne" });
  assert.equal(echecsDesTaches([t("digest", { payload: { test: true }, status: "error" }), t("digest")]).recap, null);
  assert.equal(echecsDesTaches([t("digest"), erreur]).recap, null);
});

test("alerte pas partie : dite tant que le lot n'est pas marqué alerté ; reprise par le rattrapage, plus rien", () => {
  const lot = t("daily", { payload: { matin: true }, result: { alerte_en_echec: "Lecture des nombres du matin impossible : panne", alerte_en_echec_le: "2026-11-16T05:20:00Z" } });
  assert.deepEqual(echecsDesTaches([lot]).alerte, { le: "2026-11-16T05:20:00Z", message: "Lecture des nombres du matin impossible : panne" });
  assert.equal(echecsDesTaches([{ ...lot, alerted_at: "2026-11-16T06:15:00Z" }]).alerte, null);
  assert.equal(echecsDesTaches([t("daily", { payload: {}, result: { alerte_en_echec: "x" } })]).alerte, null, "une collecte à la main n'est pas le matin");
});
