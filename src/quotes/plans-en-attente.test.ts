import assert from "node:assert/strict";
import { test } from "node:test";
import { garderLesPlans, oublierLesPlans, plansRepris, PLANS_EN_ATTENTE_MAX_MS, voirLesPlans } from "./plans-en-attente";

const plan = (nom: string, type = "application/pdf", taille = 8) => new File(["x".repeat(taille)], nom, { type });
const t0 = 1_800_000_000_000;

test("les plans lâchés sur la page du chantier sont vus par sa feuille de devis, puis oubliés", () => {
  garderLesPlans("p1", "m1", [plan("a.pdf"), plan("b.pdf")], t0);
  assert.deepEqual(voirLesPlans("p1", "m1", t0 + 1000).map((f) => f.name), ["a.pdf", "b.pdf"]);
  assert.equal(voirLesPlans("p1", "m1", t0 + 1500).length, 2, "un second rendu les voit encore");
  oublierLesPlans();
  assert.deepEqual(voirLesPlans("p1", "m1", t0 + 2000), []);
});

test("au-delà d'une minute, ils sont jetés", () => {
  garderLesPlans("p1", "m1", [plan("a.pdf")], t0);
  assert.equal(voirLesPlans("p1", "m1", t0 + PLANS_EN_ATTENTE_MAX_MS).length, 1, "une minute pile : encore là");
  assert.deepEqual(voirLesPlans("p1", "m1", t0 + PLANS_EN_ATTENTE_MAX_MS + 1), []);
  assert.deepEqual(voirLesPlans("p1", "m1", t0), [], "jetés, ils ne reviennent pas");
});

test("une horloge qui recule ne les garde pas", () => {
  garderLesPlans("p1", "m1", [plan("a.pdf")], t0);
  assert.deepEqual(voirLesPlans("p1", "m1", t0 - 1), []);
});

test("un autre chantier, ou un autre membre connecté : jetés", () => {
  garderLesPlans("p1", "m1", [plan("a.pdf")], t0);
  assert.deepEqual(voirLesPlans("p2", "m1", t0), []);
  assert.deepEqual(voirLesPlans("p1", "m1", t0), [], "jetés au premier regard d'un autre chantier");
  garderLesPlans("p1", "m1", [plan("a.pdf")], t0);
  assert.deepEqual(voirLesPlans("p1", "m2", t0), []);
  assert.deepEqual(voirLesPlans("p1", "m1", t0), []);
  garderLesPlans("p1", "m1", [plan("a.pdf")], t0);
  assert.deepEqual(voirLesPlans(null, "m1", t0), []);
  garderLesPlans("p1", "", [plan("a.pdf")], t0);
  assert.deepEqual(voirLesPlans("p1", "", t0), [], "sans membre connu, rien n'est gardé");
});

test("la feuille du devis reprend les plans par le chemin habituel : formats, nombre, une seule fois", () => {
  garderLesPlans("p1", "m1", [plan("plan.pdf"), plan("photo.heic", "image/heic"), plan("note.txt", "text/plain"), plan("coupe.png", "image/png")], t0);
  const r = plansRepris(true, "p1", "m1", 20, t0 + 500);
  assert.deepEqual(r.fichiers.map((f) => f.name), ["plan.pdf", "coupe.png"]);
  assert.match(r.refus ?? "", /photo\.heic/);
  oublierLesPlans();
  assert.deepEqual(plansRepris(true, "p1", "m1", 20, t0 + 600), { fichiers: [], refus: null });
});

test("la place laissée par le plan publié et les plans du dossier est respectée", () => {
  garderLesPlans("p1", "m1", [plan("a.pdf"), plan("b.pdf"), plan("c.pdf")], t0);
  const r = plansRepris(true, "p1", "m1", 2, t0);
  assert.deepEqual(r.fichiers.map((f) => f.name), ["a.pdf", "b.pdf"]);
  assert.match(r.refus ?? "", /1 plan n'est pas ajouté/);
  oublierLesPlans();
});

test("une feuille qui ne s'ouvre pas sur les plans ne reprend rien", () => {
  garderLesPlans("p1", "m1", [plan("a.pdf")], t0);
  assert.deepEqual(plansRepris(false, "p1", "m1", 20, t0), { fichiers: [], refus: null });
  oublierLesPlans();
});
