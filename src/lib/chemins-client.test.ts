import assert from "node:assert/strict";
import { test } from "node:test";
import { cheminDevis, LIEN_INTROUVABLE } from "./chemins-client";

test("adresses sous /devis : lien du client, page de l'équipe, sinon la page neutre", () => {
  const jeton = "A".repeat(43);
  assert.equal(cheminDevis(`/devis/accepter/${jeton}`), "lien-client");
  assert.equal(cheminDevis(`/devis/accepter/${jeton}/pdf`), "lien-client");
  assert.equal(cheminDevis(`/devis/accepter/${jeton}/icone`), "lien-client");
  assert.equal(cheminDevis("/devis/nouveau"), "equipe");
  for (const faute of ["/devis", "/devis/", "/devis/accepter", "/devis/accepte/abc", "/Devis/accepter/abc", "/DEVIS", "/devis-accepter/abc", "/devisx", "/Devis/nouveau", "/devis/nouveau/x", "/devis/x.png", LIEN_INTROUVABLE]) {
    assert.equal(cheminDevis(faute), "lien-introuvable", faute);
  }
  for (const autre of ["/", "/login", "/entreprises/x/devis/y", "/apercu/devis/x", "/api/devis/x/pdf", "/tri"]) {
    assert.equal(cheminDevis(autre), "hors-devis", autre);
  }
});
