import assert from "node:assert/strict";
import { test } from "node:test";
import { cleDEntreprise, formeJuridique, nomsRetenus } from "./entreprises";
import { ENTREPRISE_NON_LUE } from "./personnes";

// Des noms inventés (aucun nom des vrais devis).
const D = (id: string, entreprise: string, localite: string | null, nombre_elements: number, depose_le = "2026-12-11T10:00:00Z") => ({ id, entreprise, localite, nombre_elements, depose_le });

test("une seule forme du nom par entreprise : celle de la lecture la plus complète", () => {
  const noms = nomsRetenus([
    D("a", "vitrerie Exemple Line", "Village Essai", 9),
    D("b", "Vitrerie Exemple Line", "Village essai", 12),
    D("c", "Vitrerie Exemple line SA", "VILLAGE ESSAI", 4),
  ]);
  assert.deepEqual([...noms.values()], ["Vitrerie Exemple Line", "Vitrerie Exemple Line", "Vitrerie Exemple Line"]);
  // À égalité d'éléments : la plus récente.
  const egal = nomsRetenus([D("a", "Essai Sàrl", "Ville", 5, "2026-12-01T00:00:00Z"), D("b", "ESSAI SARL", "Ville", 5, "2026-12-10T00:00:00Z")]);
  assert.equal(egal.get("a"), "ESSAI SARL");
});

test("deux entreprises différentes ne sont jamais fusionnées", () => {
  const noms = nomsRetenus([
    D("a", "Menuiserie Essai SA", "Ville", 10),
    D("b", "Menuiserie Essai SA", "Autre ville", 3), // même nom, autre localité : une autre entreprise
    D("c", "Menuiserie Essai Fils SA", "Ville", 2), // un mot de plus : une autre entreprise
    D("d", "Menuiserie Essai", null, 1), // sans localité lue : seule
    D("e", ENTREPRISE_NON_LUE, "Ville", 20),
  ]);
  assert.deepEqual([...noms.values()], ["Menuiserie Essai SA", "Menuiserie Essai SA", "Menuiserie Essai Fils SA", "Menuiserie Essai", ENTREPRISE_NON_LUE]);
  assert.equal(cleDEntreprise({ entreprise: "Menuiserie Essai", localite: null }), null);
  assert.notEqual(cleDEntreprise({ entreprise: "Menuiserie Essai SA", localite: "Ville" }), cleDEntreprise({ entreprise: "Menuiserie Essai SA", localite: "Autre ville" }));
});

test("relecture : une SA et une Sàrl de même nom et de même localité restent deux entreprises", () => {
  const noms = nomsRetenus([
    D("a", "Bois Essai SA", "Ville", 10),
    D("b", "Bois Essai Sàrl", "Ville", 3),
    D("c", "Bois Essai", "Ville", 20), // sans forme : on ne sait pas laquelle, il reste seul
    D("d", "bois essai S.A.", "Ville", 1),
  ]);
  assert.deepEqual([...noms.values()], ["Bois Essai SA", "Bois Essai Sàrl", "Bois Essai", "Bois Essai SA"]);
  assert.equal(formeJuridique("Holzbau Essai AG"), "sa");
  assert.equal(formeJuridique("Essai GmbH"), "sarl");
  assert.equal(formeJuridique("Vitrerie Exemple Line"), null);
  // Une seule forme dans le groupe : les noms sans forme s'y joignent (le cas des vrais devis).
  assert.deepEqual([...nomsRetenus([D("a", "Essai Line", "Ville", 9), D("b", "Essai Line SA", "Ville", 4)]).values()], ["Essai Line", "Essai Line"]);
});
