import assert from "node:assert/strict";
import { test } from "node:test";
import { displayPositions, isAcceptedVersion, isSignedOnline, quoteAmounts, wonNet } from "./amounts";
import type { QuotePosition } from "./positions";

function position(designation: string, quantity: number, unitPrice: number, total: number, option = false): QuotePosition {
  return {
    cfc: "224.0",
    designation,
    quantity,
    unit: "m2",
    matched_item_id: null,
    item_label: null,
    unit_price: unitPrice,
    total,
    confidence: null,
    source: null,
    note: null,
    ...(option ? { option: true } : {}),
  };
}

// MS 2026-002 de la base locale : totaux enregistrés avec l'ancien arrondi (1283.34 pour 25.9 × 49.55), accepté en version 0
// le 1er novembre à 0 h 15 UTC, avant la règle d'arrondi unique.
const MS_002_POSITIONS = [
  position("Couverture en tuiles plates à emboîtement", 236, 48, 11328),
  position("Lattage et contre-lattage", 236, 23.05, 5439.8),
  position("Faîtage", 18.2, 51.05, 929.11),
  position("Façon de rives", 25.9, 49.55, 1283.34),
];

const MS_002 = {
  version: 0,
  accepted_at: "2026-11-01T00:15:01.153Z",
  accepted_version: 0,
  accepted_net: 18980.25,
  accepted_gross: 20517.65,
  outcome_amount: 18980.25,
  total: 18980.25,
  positions: MS_002_POSITIONS,
};

// MS 2026-003 : totaux enregistrés et recalculés identiques.
const MS_003 = {
  version: 0,
  accepted_at: "2026-10-31T19:25:37.782Z",
  accepted_version: 0,
  accepted_net: 15910.84,
  accepted_gross: 17199.64,
  outcome_amount: 15910.84,
  total: 15910.84,
  positions: [
    position("Couverture en tuiles plates", 235.95, 48, 11325.6),
    position("Lattage épicéa/sapin 24x48 mm", 235.95, 10.05, 2371.3),
    position("Faîtage", 18.2, 51.05, 929.11),
    position("Façon de rives", 25.93, 49.55, 1284.83),
  ],
};

test("version acceptée : la version affichée est celle que le client a signée", () => {
  assert.equal(isAcceptedVersion(MS_002), true);
  assert.equal(isAcceptedVersion({ ...MS_002, version: 1 }), false);
  assert.equal(isAcceptedVersion({ version: 0, accepted_at: null, accepted_version: null }), false);
});

test("MS 2026-002 : montants acceptés partout, lignes enregistrées (1283.34)", () => {
  assert.deepEqual(quoteAmounts(MS_002), { net: 18980.25, gross: 20517.65, source: "accepte" });
  const lines = displayPositions(MS_002);
  assert.equal(lines[3].total, 1283.34);
  assert.equal(Math.round(lines.reduce((sum, p) => sum + (p.total ?? 0), 0) * 100) / 100, 18980.25);
});

test("même devis accepté après la règle unique : HT accepté = somme recalculée, lignes recalculées (1283.35)", () => {
  const after = { ...MS_002, accepted_net: 18980.26, accepted_gross: 20517.66 };
  const lines = displayPositions(after);
  assert.equal(lines[3].total, 1283.35);
  assert.equal(Math.round(lines.reduce((sum, p) => sum + (p.total ?? 0), 0) * 100) / 100, 18980.26);
  assert.deepEqual(quoteAmounts(after), { net: 18980.26, gross: 20517.66, source: "accepte" });
});

test("version acceptée dont aucune somme ne tombe juste : lignes recalculées, totaux acceptés", () => {
  const odd = { ...MS_002, accepted_net: 18000, accepted_gross: 19458 };
  assert.equal(displayPositions(odd)[3].total, 1283.35);
  assert.deepEqual(quoteAmounts(odd), { net: 18000, gross: 19458, source: "accepte" });
});

test("même devis en version 1 : recalcul de la version courante", () => {
  const changed = { ...MS_002, version: 1 };
  assert.equal(displayPositions(changed)[3].total, 1283.35);
  assert.deepEqual(quoteAmounts(changed), { net: 18980.26, gross: 20517.66, source: "devis" });
});

test("options choisies comptées dans la somme acceptée", () => {
  const withOption = {
    ...MS_002,
    positions: [...MS_002_POSITIONS, position("Fenêtre de toit", 1, 1726.5, 1726.5, true)],
    accepted_net: 20706.75,
    accepted_gross: 22384.00,
  };
  // Avec l'option choisie (rang 4), les totaux enregistrés tombent juste.
  assert.equal(displayPositions(withOption, new Set([4]))[3].total, 1283.34);
  assert.deepEqual(quoteAmounts(withOption, new Set([4])), { net: 20706.75, gross: 22384, source: "accepte" });
  // Sans le choix, aucune somme ne tombe juste : lignes recalculées.
  assert.equal(displayPositions(withOption)[3].total, 1283.35);
  // Version non acceptée : le total du devis de base, puis avec l'option choisie.
  const draft = { ...withOption, accepted_at: null, accepted_version: null, accepted_net: null, accepted_gross: null };
  assert.equal(quoteAmounts(draft).net, 18980.26);
  assert.equal(quoteAmounts(draft, new Set([4])).net, 20706.76);
});

test("MS 2026-003 : 15910.84 / 17199.64", () => {
  assert.deepEqual(quoteAmounts(MS_003), { net: 15910.84, gross: 17199.64, source: "accepte" });
  assert.deepEqual(quoteAmounts({ ...MS_003, version: 1 }), { net: 15910.84, gross: 17199.64, source: "devis" });
});

test("HT d'une affaire : accepté, sinon noté dans le suivi, sinon total", () => {
  const signed = { accepted_at: "2026-11-01T00:15:01Z", accepted_version: 0, sent_version: 0 };
  const none = { accepted_at: null, accepted_version: null, sent_version: 0 };
  assert.equal(wonNet({ ...signed, accepted_net: 18980.25, outcome_amount: 19000, total: 18980.26 }), 18980.25);
  assert.equal(wonNet({ ...signed, accepted_net: null, outcome_amount: 19000, total: 18980.26 }), 19000);
  assert.equal(wonNet({ ...none, accepted_net: 18980.25, outcome_amount: 210232.98, total: 1 }), 210232.98);
  assert.equal(wonNet({ ...none, accepted_net: null, outcome_amount: null, total: 17915.5 }), 17915.5);
  assert.equal(wonNet({ ...none, accepted_net: null, outcome_amount: null, total: null }), null);
});

test("signé en version 0, rouvert puis renvoyé en version 1 : attend une nouvelle signature, HT du suivi", () => {
  const reopened = { accepted_at: "2026-10-30T10:00:00Z", accepted_version: 0, sent_version: 1, accepted_net: 1000, outcome_amount: 1200, total: 1200 };
  assert.equal(isSignedOnline(reopened), false);
  assert.equal(wonNet(reopened), 1200);
  // Modifié après la signature sans être renvoyé : la signature porte toujours sur la version envoyée.
  const edited = { ...reopened, sent_version: 0, outcome_amount: 1000 };
  assert.equal(isSignedOnline(edited), true);
  assert.equal(wonNet({ ...edited, outcome_amount: 1500 }), 1000);
  // La version 1 signée à son tour : le nouveau HT accepté.
  assert.equal(wonNet({ ...reopened, accepted_version: 1, accepted_net: 1200 }), 1200);
  assert.equal(isSignedOnline({ accepted_at: null, accepted_version: null, sent_version: 0 }), false);
});
