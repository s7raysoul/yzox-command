import assert from "node:assert/strict";
import { test } from "node:test";
import { round2 } from "@/estimates/numbers";
import { quoteDocument } from "@/quotes/document";
import { optionsNet, parseChosenOptions, quoteLineTotal, quoteOptions, quoteTotals, readPositions, round05, type QuotePosition } from "@/quotes/positions";

/** Les totaux d'avant la deuxième vague (sans remise : travaux = HT, ni rabais ni escompte). */
const avant = ({ net, vat, gross, missing }: { net: number; vat: number; gross: number; missing: number }) => ({ net, vat, gross, missing });

function position(quantity: number, unitPrice: number | null, total: number | null): QuotePosition {
  return {
    cfc: null,
    designation: "Poste",
    quantity,
    unit: "m",
    matched_item_id: null,
    item_label: null,
    unit_price: unitPrice,
    total,
    confidence: "haute",
    source: null,
    note: null,
  };
}

// Devis 2026-002 tel qu'enregistré : la dernière ligne garde 1283.34, arrondi d'une version antérieure (25.9 × 49.55 = 1283.345).
const STORED_2026_002 = [position(236, 48, 11328), position(236, 23.05, 5439.8), position(18.2, 51.05, 929.11), position(25.9, 49.55, 1283.34)];

test("total de ligne : arrondi au centime, demi-centime vers le haut malgré l'erreur des flottants", () => {
  assert.equal(quoteLineTotal(25.9, 49.55), 1283.35);
  assert.equal(quoteLineTotal(0.69, 45.5), 31.4);
  assert.equal(quoteLineTotal(18.2, 51.05), 929.11);
  assert.equal(quoteLineTotal(12, null), null);
});

test("postes lus : chaque total est recalculé, un total enregistré avec un autre arrondi n'est pas repris", () => {
  const positions = readPositions(STORED_2026_002);
  assert.deepEqual(
    positions.map((p) => p.total),
    [11328, 5439.8, 929.11, 1283.35],
  );
  assert.equal(readPositions([position(3, null, 99)])[0].total, null);
  assert.deepEqual(readPositions(null), []);
});

test("totaux du devis 2026-002 : hors TVA = somme des lignes affichées, TVA aux 5 centimes", () => {
  const positions = readPositions(STORED_2026_002);
  const totals = avant(quoteTotals(positions));
  assert.equal(totals.net, round2(positions.reduce((sum, p) => sum + (p.total ?? 0), 0)));
  assert.deepEqual(totals, { net: 18980.26, vat: 1537.4, gross: 20517.66, missing: 0 });
});

test("TVA arrondie aux 5 centimes ; poste sans prix hors du total", () => {
  assert.equal(round05(81.0405), 81.05);
  assert.equal(round05(81.024), 81);
  const totals = avant(quoteTotals(readPositions([position(1, 1000.5, null), position(2, null, null)])));
  assert.deepEqual(totals, { net: 1000.5, vat: 81.05, gross: 1081.55, missing: 1 });
});

test("PDF et Excel : mêmes lignes et mêmes totaux que la page du devis", () => {
  const company = {
    name: "Entreprise",
    legal_name: null,
    address: null,
    phone: null,
    email: null,
    website: null,
    uid_number: null,
    base_locality: null,
    signatory_name: null,
    signatory_role: null,
    quote_validity_days: 30,
    quote_payment_terms: null,
  };
  const quote = { number: "2026-002", title: "Couverture", client_name: null, client_address: null, positions: STORED_2026_002, created_at: "2026-10-31T09:07:56Z" };
  const doc = quoteDocument(company, quote, null);
  // La page calcule chaque ligne depuis la quantité et le prix saisis (quote-editor.tsx).
  const page = STORED_2026_002.map((p) => quoteLineTotal(p.quantity, p.unit_price));
  assert.deepEqual(
    doc.positions.map((p) => p.total),
    page,
  );
  assert.deepEqual(doc.totals, quoteTotals(page.map((total, i) => ({ total, unit_price: STORED_2026_002[i].unit_price }))));
});

// Devis à la carte : deux postes de base et deux options (radiateurs 450.–, traitement anti-mousse 812.50).
const WITH_OPTIONS = readPositions([
  position(10, 100, null),
  { ...position(1, 450, null), option: true },
  position(2, 50.25, null),
  { ...position(25, 32.5, null), option: true },
]);

test("options : hors du total du devis de base, ajoutées seulement si le client les coche", () => {
  assert.deepEqual(avant(quoteTotals(WITH_OPTIONS)), { net: 1100.5, vat: 89.15, gross: 1189.65, missing: 0 });
  assert.deepEqual(avant(quoteTotals(WITH_OPTIONS, new Set([1]))), { net: 1550.5, vat: 125.6, gross: 1676.1, missing: 0 });
  // Un rang qui n'est pas une option ne change rien : un poste de base est toujours compté une fois.
  assert.deepEqual(quoteTotals(WITH_OPTIONS, new Set([0, 2])), quoteTotals(WITH_OPTIONS));
  assert.equal(quoteTotals(WITH_OPTIONS, new Set([1, 3])).net, 2363);
  assert.equal(optionsNet(WITH_OPTIONS), 1262.5);
  assert.deepEqual(
    quoteOptions(WITH_OPTIONS).map((o) => o.index),
    [1, 3],
  );
});

test("options cochées : seulement des rangs d'options, sans doublon ; liste illisible refusée", () => {
  assert.deepEqual([...parseChosenOptions("[3,1]", WITH_OPTIONS)!], [3, 1]);
  assert.deepEqual([...parseChosenOptions("", WITH_OPTIONS)!], []);
  assert.deepEqual([...parseChosenOptions("[]", WITH_OPTIONS)!], []);
  assert.equal(parseChosenOptions("[0]", WITH_OPTIONS), null);
  assert.equal(parseChosenOptions("[1,1]", WITH_OPTIONS), null);
  assert.equal(parseChosenOptions("[9]", WITH_OPTIONS), null);
  assert.equal(parseChosenOptions("[1.5]", WITH_OPTIONS), null);
  assert.equal(parseChosenOptions('["1"]', WITH_OPTIONS), null);
  assert.equal(parseChosenOptions("{", WITH_OPTIONS), null);
});

test("PDF et Excel : les options forment un bloc à part, hors des totaux", () => {
  const company = {
    name: "Entreprise",
    legal_name: null,
    address: null,
    phone: null,
    email: null,
    website: null,
    uid_number: null,
    base_locality: null,
    signatory_name: null,
    signatory_role: null,
    quote_validity_days: 30,
    quote_payment_terms: null,
  };
  const quote = { number: "2026-010", title: "Chauffage", client_name: null, client_address: null, positions: WITH_OPTIONS, created_at: "2026-11-01T09:00:00Z" };
  const doc = quoteDocument(company, quote, null);
  assert.equal(doc.positions.length, 2);
  assert.deepEqual(
    doc.options.map((o) => o.total),
    [450, 812.5],
  );
  assert.deepEqual(doc.totals, quoteTotals(WITH_OPTIONS));
  assert.equal(doc.optionsNet, 1262.5);
});
