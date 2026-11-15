import assert from "node:assert/strict";
import { test } from "node:test";
import { previewMatches, type CompanyForMatch } from "./apercu";

const company = (id: string, cfc_codes: string[], extra: Partial<CompanyForMatch> = {}): CompanyForMatch => ({
  id,
  name: id,
  short_name: id,
  is_active: true,
  cfc_codes,
  cantons: ["VD", "FR", "GE", "NE"],
  project_sizes: ["petit", "moyen", "grand"],
  wants_public_tenders: true,
  radius_km: null,
  base_east: null,
  base_north: null,
  ...extra,
});
// Fiches proposées au patron (décision du 15.11.2026 : le bois à la Charpente, le reste à la Plâtrerie).
const PLATRERIE = company("platrerie", ["271", "285", "227", "283.1", "283.2", "283.3", "283.5", "225.4"]);
const CHARPENTE = company("charpente", ["214", "224", "283.4"]);
const UNIFORM = company("uniform", ["273", "258"]);
const CARRELAGE = company("carrelage", ["281.6", "282.4"]);
const ALL = [PLATRERIE, CHARPENTE, UNIFORM, CARRELAGE];

const tender = { canton: "VD", kind: "appel_offres", lv95_east: 2540000, lv95_north: 1151000, lat: 46.5 };
const analysis = (...trades: [string, string][]) => ({
  error: null,
  is_relevant_work: true,
  size: "grand",
  trades: trades.map(([cfc, confidence]) => ({ cfc, confidence, reason: "" })),
});
const ids = (l: { company_id: string }[]) => l.map((m) => m.company_id).sort();

test("faux-plafonds en bois : la Charpente seule", () => {
  assert.deepEqual(ids(previewMatches(tender, analysis(["283.4", "haute"]), ALL)), ["charpente"]);
});

test("faux-plafonds en métal, plâtre, fibres, synthétiques, ou matériau non précisé (283 + 271) : la Plâtrerie seule", () => {
  assert.deepEqual(ids(previewMatches(tender, analysis(["283.1", "haute"]), ALL)), ["platrerie"]);
  assert.deepEqual(ids(previewMatches(tender, analysis(["283.5", "haute"]), ALL)), ["platrerie"]);
  assert.deepEqual(ids(previewMatches(tender, analysis(["283.2", "haute"]), ALL)), ["platrerie"]);
  assert.deepEqual(ids(previewMatches(tender, analysis(["283.3", "haute"]), ALL)), ["platrerie"]);
  assert.deepEqual(ids(previewMatches(tender, analysis(["283", "haute"], ["271", "moyenne"]), ALL)), ["platrerie"]);
  assert.deepEqual(previewMatches(tender, analysis(["283", "haute"]), ALL), [], "283 seul : personne (l'IA note aussi 271)");
});

test("une fiche « 283 » recevrait aussi le bois : c'est pourquoi la Plâtrerie porte les sous-codes", () => {
  const ancienne = company("platrerie-283", ["271", "283"]);
  assert.deepEqual(previewMatches(tender, analysis(["283.4", "haute"]), [ancienne]), [
    { company_id: "platrerie-283", score: 2, matched_cfc: ["283.4"] },
  ]);
});

test("score : confiance, moins 1 quand la fiche est moins précise que l'IA ; au moins 1", () => {
  const sanitaire = company("sanitaire", ["24", "25"]);
  const p = { ...tender, kind: "enquete" };
  assert.deepEqual(previewMatches(p, analysis(["25", "haute"], ["24.1", "moyenne"]), [sanitaire]), [
    { company_id: "sanitaire", score: 3, matched_cfc: ["24.1", "25"] },
  ]);
  assert.equal(previewMatches(p, analysis(["24.1", "faible"]), [sanitaire])[0].score, 1);
  assert.equal(previewMatches(p, analysis(["281.6", "moyenne"]), [CARRELAGE])[0].score, 2);
  assert.deepEqual(previewMatches(p, analysis(["281", "haute"]), [CARRELAGE]), [], "281 seul : pas le Carrelage");
  assert.deepEqual(previewMatches(p, analysis(["225", "haute"]), [PLATRERIE]), [], "225 étanchéité : pas la Plâtrerie");
});

test("filtres de la fiche : canton, taille, marchés publics, rayon, entreprise inactive, analyse en erreur ou hors métier", () => {
  const a = analysis(["283.4", "haute"]);
  assert.deepEqual(previewMatches({ ...tender, canton: "VS" }, a, [CHARPENTE]), []);
  assert.deepEqual(previewMatches(tender, { ...a, size: "petit" }, [{ ...CHARPENTE, project_sizes: ["grand"] }]), []);
  assert.equal(previewMatches(tender, { ...a, size: null }, [{ ...CHARPENTE, project_sizes: ["grand"] }]).length, 1);
  assert.deepEqual(previewMatches(tender, a, [{ ...CHARPENTE, wants_public_tenders: false }]), []);
  assert.deepEqual(previewMatches(tender, a, [{ ...CHARPENTE, is_active: false }]), []);
  assert.deepEqual(previewMatches(tender, { ...a, error: "x" }, [CHARPENTE]), []);
  assert.deepEqual(previewMatches(tender, { ...a, is_relevant_work: false }, [CHARPENTE]), []);
  assert.equal(previewMatches(tender, { ...a, is_relevant_work: null }, [CHARPENTE]).length, 1);
  assert.deepEqual(previewMatches(tender, null, [CHARPENTE]), []);
  const loin = { ...CHARPENTE, radius_km: 10, base_east: 2540000, base_north: 1171000 };
  assert.deepEqual(previewMatches(tender, a, [loin]), [], "20 km pour un rayon de 10 km");
  assert.equal(previewMatches(tender, a, [{ ...loin, radius_km: 25 }]).length, 1);
  assert.equal(previewMatches({ ...tender, lat: null }, a, [loin]).length, 1, "projet sans position : pas de rayon");
});
