import assert from "node:assert/strict";
import { test } from "node:test";
import { depotValide } from "@/estimates/ajout-serie";
import { cheminDeLaSerie, refusDuFichierSerie } from "./ajout-serie-ecran";

test("ajouter une autre série : les fichiers acceptés, comme pour un chiffrage", () => {
  assert.equal(refusDuFichierSerie("Série rectificative.xlsx", 1000), null);
  assert.equal(refusDuFichierSerie("serie.CSV", 1000), null);
  assert.equal(refusDuFichierSerie("serie.xls", 1000), "Ancien format Excel (.xls) : enregistrez le fichier au format .xlsx.");
  assert.equal(refusDuFichierSerie("serie.pdf", 1000), "Format non accepté : Excel (.xlsx, .xlsm) ou CSV.");
  assert.equal(refusDuFichierSerie("serie.xlsx", 21 * 1024 * 1024), "Le fichier dépasse 20 Mo.");
});

test("ajouter une autre série : le fichier va là où l'action l'attend", () => {
  const projet = "6f1c2b9e-1d2a-4c3b-9a8e-0b1c2d3e4f50";
  const unique = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const chemin = cheminDeLaSerie(projet, unique, "Série rectificative n° 2.xlsx");
  assert.equal(chemin, `${projet}/chiffrage/${unique}/Serie_rectificative_n_2.xlsx`);
  assert.equal(depotValide(projet, chemin), true);
});
