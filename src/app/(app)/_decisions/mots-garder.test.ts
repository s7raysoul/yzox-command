import assert from "node:assert/strict";
import { test } from "node:test";
import { motsDuPanneauGarder } from "./mots-garder";

// Vu au tour (17.11.2026) : « Oui, préparer l'offre » ouvrait « Garder Chêne-Bougeries pour », « Garder pour Charpente ».
test("garder : pour un appel d'offres, le panneau parle de préparer l'offre", () => {
  assert.deepEqual(motsDuPanneauGarder({ appelDOffres: true, lieu: "[Essai] Commune", coches: "Charpente" }), {
    titre: "Préparer l'offre pour [Essai] Commune : pour qui ?",
    bouton: "Préparer l'offre pour Charpente",
  });
  assert.equal(motsDuPanneauGarder({ appelDOffres: true, lieu: "[Essai] Commune", coches: null }).bouton, "Choisissez au moins une entreprise");
});

test("garder : pour une mise à l'enquête, « Garder … pour »", () => {
  assert.deepEqual(motsDuPanneauGarder({ appelDOffres: false, lieu: "[Essai] Commune", coches: "Chauffage et Plâtrerie" }), {
    titre: "Garder [Essai] Commune pour",
    bouton: "Garder pour Chauffage et Plâtrerie",
  });
});

// Ergonome 2, section 4 : le panneau « Non » nomme la bien notée au lieu de « dont 1 notée 4 ou 5 ».
test("écarter en « Toutes » : pour qui, avec les bien notées nommées", async () => {
  const { pourLesCochees } = await import("./mots-garder");
  const noms: Record<string, string> = { a: "Chauffage", b: "Charpente", c: "Carrelage", d: "Plâtrerie", e: "Uniform" };
  const base = { total: 5, nom: (id: string) => noms[id] ?? null, noms: (ids: readonly string[]) => ids.map((i) => noms[i]).join(" et ") };
  const tous = ["a", "b", "c", "d", "e"];
  assert.equal(pourLesCochees({ ...base, coches: [], notes: [] }), "Cochez au moins une entreprise.");
  assert.equal(pourLesCochees({ ...base, coches: ["a", "b"], notes: [] }), "Pour Chauffage et Charpente");
  assert.equal(pourLesCochees({ ...base, coches: tous, notes: [{ entreprise: "b", note: 5 }, { entreprise: "a", note: 2 }] }), "Pour vos 5 entreprises, Charpente (5/5) comprise");
  assert.equal(
    pourLesCochees({ ...base, coches: ["a", "b", "c"], notes: [{ entreprise: "b", note: 4 }, { entreprise: "a", note: 5 }] }),
    "Pour les 3 entreprises, Chauffage (5/5) et Charpente (4/5) comprises",
  );
  // Toutes bien notées : « Pour vos 5 entreprises » (ce qu'elles ont en commun n'a rien à signaler).
  assert.equal(pourLesCochees({ ...base, coches: tous, notes: tous.map((entreprise) => ({ entreprise, note: 5 })) }), "Pour vos 5 entreprises");
  assert.equal(
    pourLesCochees({ ...base, coches: tous, notes: ["a", "b", "c"].map((entreprise) => ({ entreprise, note: 4 })) }),
    "Pour vos 5 entreprises, dont 3 notées 4 ou 5",
  );
});
