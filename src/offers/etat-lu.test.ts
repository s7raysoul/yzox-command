import assert from "node:assert/strict";
import { test } from "node:test";
import { suivreEtatLu } from "./etat-lu";

test("état lu par l'éditeur : figé à l'ouverture ; renouvelé seulement par un enregistrement réussi de l'onglet (point 1)", () => {
  const ouverture = { statut: "pret", modifieLe: "2026-11-15T08:00:00.000Z" };
  assert.deepEqual(suivreEtatLu(ouverture, null), ouverture);
  assert.deepEqual(suivreEtatLu(ouverture, { message: "Attribué." } as never), ouverture, "une autre action ne le change pas");
  assert.deepEqual(suivreEtatLu(ouverture, { error: "Cette offre a changé depuis l'ouverture de cette page : rechargez." }), ouverture, "un refus non plus");
  const apres = { statut: "brouillon", modifieLe: "2026-11-15T08:05:00.000Z" };
  assert.deepEqual(suivreEtatLu(ouverture, { lu: apres }), apres);
});
