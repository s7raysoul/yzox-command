import assert from "node:assert/strict";
import { test } from "node:test";
import { adresseNouveauDevis, MOTS_ETAT, remarqueLisible } from "./etat-devis";
import { lienDuDevis } from "./lien-du-devis";
import { MOTS_DES_ETATS } from "./par-etat";

const Q = "11111111-1111-4111-8111-111111111111";

test("adresses : la page d'un devis vit sous Chantiers, jamais sous /devis (pages du client)", () => {
  assert.equal(lienDuDevis(Q), `/chantiers/devis/${Q}`);
  assert.equal(adresseNouveauDevis(), "/chantiers/devis/nouveau");
  assert.equal(adresseNouveauDevis({ projet: "p1", entreprise: "e1" }), "/chantiers/devis/nouveau?projet=p1&entreprise=e1");
  assert.equal(adresseNouveauDevis({ client: "c1" }), "/chantiers/devis/nouveau?client=c1");
  assert.ok(!lienDuDevis(Q).startsWith("/devis"));
});

test("un seul mot par état, au singulier et au pluriel", () => {
  assert.deepEqual(
    Object.values(MOTS_ETAT).map((m) => m.un),
    ["À finir", "À relancer", "Envoyé", "Signé", "Perdu"],
  );
  assert.deepEqual(
    Object.values(MOTS_ETAT).map((m) => m.plusieurs),
    ["À finir", "À relancer", "Envoyés", "Signés", "Perdus"],
  );
  for (const [etat, mots] of Object.entries(MOTS_ETAT)) assert.equal(mots.plusieurs, MOTS_DES_ETATS[etat as keyof typeof MOTS_DES_ETATS]);
});

test("remarque de l'IA lisible : sans reste technique", () => {
  assert.equal(remarqueLisible("Vérifier nb d'étages. ```Wait```"), "Vérifier nb d'étages.");
  assert.equal(remarqueLisible(null), "");
});
