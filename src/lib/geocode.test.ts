import assert from "node:assert/strict";
import { test } from "node:test";
import { geocodeLocality, libelleCorrespond } from "./geocode";

// La localité de base située par geo.admin.ch (relecture du 16.11.2026) : le premier résultat n'est gardé que s'il est bien la
// localité saisie. Réponses du service simulées : aucun appel réel.

test("le nom du résultat contient la localité saisie (sans accents ni majuscules) ou son numéro postal", () => {
  assert.equal(libelleCorrespond("1630 Bulle", "Bulle"), true);
  assert.equal(libelleCorrespond("1630 Bulle", "bulle"), true);
  assert.equal(libelleCorrespond("1630 Bulle", "1630 Bulle"), true);
  assert.equal(libelleCorrespond("1630 Bulle", "1630"), true);
  assert.equal(libelleCorrespond("Neuchâtel (NE)", "Neuchatel"), true);
  assert.equal(libelleCorrespond("1700 Fribourg", "CH-1700 Fribourg"), true);
  assert.equal(libelleCorrespond("1630 Bulle", "Bul"), false, "un morceau de nom ne suffit pas");
  assert.equal(libelleCorrespond("1637 Charmey (Gruyère)", "Charmeyy"), false);
  assert.equal(libelleCorrespond("1630 Bulle", "Essaiville"), false, "une localité inventée n'a jamais la position d'une autre");
  assert.equal(libelleCorrespond("1700 Fribourg", "1630 Bulle"), false);
});

test("geocodeLocality : la position seulement si le résultat est la localité saisie ; la requête ne change pas", async () => {
  const avant = globalThis.fetch;
  const demandes: string[] = [];
  const reponse = (label: string) =>
    (async (url: string | URL) => {
      demandes.push(String(url));
      return new Response(JSON.stringify({ results: [{ attrs: { label, x: 1163000, y: 2571000 } }] }), { status: 200 });
    }) as typeof fetch;
  try {
    globalThis.fetch = reponse("<b>1630 Bulle</b>");
    assert.deepEqual(await geocodeLocality("Bulle"), { east: 2571000, north: 1163000, label: "1630 Bulle" });
    globalThis.fetch = reponse("<b>1637 Charmey (Gruyère)</b>");
    assert.equal(await geocodeLocality("Essaiville"), null);
    const params = new URL(demandes[0]).searchParams;
    assert.deepEqual([params.get("searchText"), params.get("limit"), params.get("origins")], ["Bulle", "1", "zipcode,gg25"]);
  } finally {
    globalThis.fetch = avant;
  }
});
