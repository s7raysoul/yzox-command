import assert from "node:assert/strict";
import { test } from "node:test";
import { montantDeLaLigne } from "./montant-ligne";

// signe_ht (chantiers_page, 20261117460000) : lu comme les montants voisins, dit en Signé, jamais additionné au devis.

const devis = (ht: number) => ({ numero: "2026-001", statut: null, ht, ttc: null, prixManquants: 0 });

test("signe_ht : la ligne Signé dit le montant gagné ; sans lui, celui du devis ; hors de Signé, le devis", () => {
  assert.equal(montantDeLaLigne({ etape: "signe", signeHt: 85000, devis: null, listes: [] }), "CHF 85'000.00 HT");
  // Une ligne signée par un devis : signe_ht compte déjà ce devis (au montant du mur) ; il l'emporte, sans addition.
  assert.equal(montantDeLaLigne({ etape: "signe", signeHt: 24500, devis: devis(20000), listes: [] }), "CHF 24'500.00 HT");
  assert.equal(montantDeLaLigne({ etape: "signe", signeHt: null, devis: devis(136.8), listes: [] }), "CHF 136.80 HT");
  assert.equal(montantDeLaLigne({ etape: "devis", signeHt: null, devis: devis(136.8), listes: ["devis_a_completer"] }), "CHF 136.80 HT pour l'instant");
  assert.equal(montantDeLaLigne({ etape: "signe", signeHt: null, devis: null, listes: [] }), null);
});
