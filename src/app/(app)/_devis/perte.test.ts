import assert from "node:assert/strict";
import { test } from "node:test";
import { CLE_PERTE, lireLaPerte, noterLaPerte } from "./perte";

// Un enregistrement qui échoue en quittant la page d'un devis : dit une fois par la page suivante, avec le lien du devis.

function memoire() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}

test("le mot gardé en quittant est dit une seule fois, avec le numéro et le lien pour revenir au devis", () => {
  const s = memoire();
  assert.equal(lireLaPerte(s), null);
  noterLaPerte(s, { id: "q1", numero: "2026-004" });
  assert.deepEqual(lireLaPerte(s), { texte: "Le dernier changement du devis n° 2026-004 n'a pas pu être enregistré.", voir: "/chantiers/devis/q1" });
  assert.equal(lireLaPerte(s), null, "dit une fois");
});

test("sans stockage, ou avec un mot abîmé : rien ne casse, rien n'est dit", () => {
  assert.doesNotThrow(() => noterLaPerte(null, { id: "q1", numero: "1" }));
  assert.equal(lireLaPerte(undefined), null);
  const s = memoire();
  s.setItem(CLE_PERTE, "{pas du json");
  assert.equal(lireLaPerte(s), null);
  const plein = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: () => {} };
  assert.doesNotThrow(() => noterLaPerte(plein, { id: "q1", numero: "1" }));
});
