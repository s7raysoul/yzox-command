import assert from "node:assert/strict";
import { test } from "node:test";
import { CFC_GROUPS } from "@/lib/referentiels";
import { autresMetiers, metierDeLaListe, metiersAEnregistrer } from "./metiers";

test("la liste de l'écran contient les faux-plafonds et les revêtements coupe-feu, à leur place", () => {
  const enveloppe = CFC_GROUPS.find((g) => g.label === "Enveloppe du bâtiment")!.codes.map((c) => c.code);
  const interieur = CFC_GROUPS.find((g) => g.label === "Aménagements intérieurs")!.codes.map((c) => c.code);
  assert.deepEqual(enveloppe.slice(enveloppe.indexOf("225"), enveloppe.indexOf("225") + 3), ["225", "225.4", "226"]);
  assert.deepEqual(interieur.slice(interieur.indexOf("282.4"), interieur.indexOf("282.4") + 6), [
    "282.4", "283", "283.2", "283.3", "283.4", "285",
  ]);
  assert.ok(["283", "283.2", "283.3", "283.4", "225.4"].every(metierDeLaListe));
  assert.equal(metierDeLaListe("toString"), false, "une clé de l'objet n'est pas un code");
});

test("autres métiers : les codes de la fiche absents de la liste, sans doublon", () => {
  assert.deepEqual(autresMetiers(["271", "999.9", "283", "999.9", " 123 "]), ["999.9", "123"]);
  assert.deepEqual(autresMetiers(null), []);
});

test("enregistrer sans rien changer conserve tous les codes, y compris ceux absents de la liste", () => {
  const fiche = ["271", "285", "227", "283", "225.4", "999.9"];
  // Le navigateur envoie toutes les cases cochées : celles de la liste et la case « Autre métier : 999.9 ».
  assert.deepEqual(metiersAEnregistrer(fiche, fiche), fiche);
});

test("décocher retire le code ; un code inconnu qui n'était pas dans la fiche est refusé", () => {
  const fiche = ["271", "999.9"];
  assert.deepEqual(metiersAEnregistrer(["271"], fiche), ["271"], "case décochée : retiré");
  assert.deepEqual(metiersAEnregistrer(["271", "999.9", "888", "toString"], fiche), ["271", "999.9"], "888 et toString refusés");
  assert.deepEqual(metiersAEnregistrer(["283", "283", "271"], []), ["283", "271"], "sans doublon, nouvelle fiche");
});
