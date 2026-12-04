import assert from "node:assert/strict";
import { test } from "node:test";
import { garderLesPlans, oublierLesPlans, voirLesPlans } from "./plans-en-attente";

const plan = (nom: string) => new File(["%PDF-1.4"], nom, { type: "application/pdf" });

test("les plans lâchés sur la page du chantier sont vus par sa feuille de devis, puis oubliés", () => {
  garderLesPlans("p1", [plan("a.pdf"), plan("b.pdf")]);
  assert.deepEqual(voirLesPlans("p1").map((f) => f.name), ["a.pdf", "b.pdf"]);
  assert.equal(voirLesPlans("p1").length, 2, "un second rendu les voit encore");
  oublierLesPlans();
  assert.deepEqual(voirLesPlans("p1"), []);
});

test("ceux d'un autre chantier ne sont jamais vus", () => {
  garderLesPlans("p1", [plan("a.pdf")]);
  assert.deepEqual(voirLesPlans("p2"), []);
  assert.deepEqual(voirLesPlans(null), []);
  garderLesPlans("p1", []);
  assert.deepEqual(voirLesPlans("p1"), []);
});
