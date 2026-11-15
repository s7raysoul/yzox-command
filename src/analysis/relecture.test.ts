import assert from "node:assert/strict";
import { test } from "node:test";
import { formatTrades, isOutside, parseFicheOverride, parseIds } from "./relecture";

const A = "32cf1e7c-05ef-45dc-b748-d73cc4737fbd";
const B = "68ea7073-ea24-4b27-89e4-f7dda360c149";

test("relecture : les identifiants d'une liste, sans doublon, commentaires ignorés", () => {
  assert.deepEqual(parseIds(`${A}, ${B.toUpperCase()}\n# Meyrin\n${A} # Pully encore`), { ids: [A, B], invalid: [] });
  assert.deepEqual(parseIds(`${A} pully 1234`), { ids: [A], invalid: ["pully", "1234"] });
  assert.deepEqual(parseIds(""), { ids: [], invalid: [] });
});

test("relecture : la sauvegarde doit être hors du dépôt", () => {
  assert.equal(isOutside("/tmp/erigo-relectures", "/Users/x/depot"), true);
  assert.equal(isOutside("/Users/x/depot-voisin/s", "/Users/x/depot"), true);
  assert.equal(isOutside("/Users/x/depot/sauvegardes", "/Users/x/depot"), false);
  assert.equal(isOutside("/Users/x/depot", "/Users/x/depot"), false);
});

test("relecture : fiche essayée à blanc", () => {
  assert.deepEqual(parseFicheOverride("Charpente=214, 224,283.4"), { company: "Charpente", codes: ["214", "224", "283.4"] });
  assert.equal(parseFicheOverride("Charpente"), null);
  assert.equal(parseFicheOverride("Charpente="), null);
});

test("relecture : codes notés, avec leur confiance", () => {
  assert.equal(formatTrades([]), "(aucun métier)");
  assert.equal(formatTrades([{ cfc: "283.4", confidence: "haute" }, { cfc: "271", confidence: "faible" }]), "283.4 haute, 271 faible");
});
