import assert from "node:assert/strict";
import { test } from "node:test";
import { memeInstant, suivreEtatLu } from "./etat-lu";

test("état lu par l'éditeur : figé à l'ouverture ; renouvelé seulement par l'état que renvoie une écriture de l'onglet", () => {
  const ouverture = { statut: "pret", envoyeLe: null };
  assert.deepEqual(suivreEtatLu(ouverture, null), ouverture);
  assert.deepEqual(suivreEtatLu(ouverture, { message: "Attribué." }), ouverture, "une autre action ne le change pas");
  assert.deepEqual(suivreEtatLu(ouverture, { error: "Cette offre vient de partir : rechargez la page." }), ouverture, "un refus sans état non plus");
  const apres = { statut: "brouillon", envoyeLe: null };
  assert.deepEqual(suivreEtatLu(ouverture, { message: "Enregistré.", lu: apres }), apres);
  assert.deepEqual(suivreEtatLu(ouverture, { error: "Envoi impossible : refusé", lu: apres }), apres, "un envoi raté qui a laissé l'offre telle qu'écrite");
});

test("même instant : formats de la base et du navigateur ; aucun = aucun", () => {
  assert.equal(memeInstant("2026-11-15T09:00:00+00:00", "2026-11-15T09:00:00.000Z"), true);
  assert.equal(memeInstant(null, null), true);
  assert.equal(memeInstant(null, "2026-11-15T09:00:00.000Z"), false);
  assert.equal(memeInstant("2026-11-15T09:00:00.000Z", "2026-11-15T09:00:01.000Z"), false);
});
