import assert from "node:assert/strict";
import { test } from "node:test";
import type { EstimatePosition } from "./positions";
import { CHIFFRAGE_REFAIT, clePoste, lirePrixSaisis } from "./saisie";

// Les prix saisis dans le tableau du chiffrage (relecture du 16.11.2026, B3 et B7) : rattachés au poste par sa feuille et sa
// ligne, refusés si le chiffrage a été refait entre-temps, 4 décimales au plus. Postes inventés, aucune base.

const poste = (row: number, feuille_rang = 2): EstimatePosition => ({
  row,
  feuille_rang,
  position: `1.${row}`,
  designation: `[Essai] Poste ${row}`,
  context: null,
  quantity: 3,
  unit: "m2",
  matched_item_id: null,
  item_label: null,
  unit_price: null,
  total: null,
  confidence: null,
  note: null,
});
const LE = "2026-11-16T10:00:00.123456+00:00";

test("B3 : chaque prix va à son poste (feuille et ligne), quel que soit son rang dans la liste", () => {
  const postes = [poste(5), poste(7), poste(2, 3)];
  assert.deepEqual(postes.map(clePoste), ["2-5", "2-7", "3-2"]);
  const r = lirePrixSaisis(postes, [["lu", LE], ["price_3-2", "12.50"], ["price_2-5", ""]], LE);
  assert.ok("prices" in r);
  assert.deepEqual([...r.prices], [[2, 12.5], [0, null]]);
});

test("B3 : chiffrage refait entre-temps (autre date, ou un poste qui n'existe plus) → rien n'est lu, « rechargez »", () => {
  const postes = [poste(5), poste(7)];
  assert.deepEqual(lirePrixSaisis(postes, [["lu", "2026-11-16T09:00:00+00:00"], ["price_2-5", "10"]], LE), { error: CHIFFRAGE_REFAIT });
  assert.deepEqual(lirePrixSaisis(postes, [["price_2-5", "10"]], LE), { error: CHIFFRAGE_REFAIT }, "un ancien formulaire, sans date");
  assert.deepEqual(lirePrixSaisis(postes, [["lu", LE], ["price_2-9", "10"]], LE), { error: CHIFFRAGE_REFAIT });
  assert.deepEqual(lirePrixSaisis(postes, [["lu", LE], ["price_0", "10"]], LE), { error: CHIFFRAGE_REFAIT }, "l'ancien champ au rang");
  assert.equal(CHIFFRAGE_REFAIT, "Le chiffrage a été refait entre-temps : rechargez.");
});

test("B7 : plus de 4 décimales refusées ; 4 acceptées ; illisible ou négatif refusé comme avant", () => {
  const postes = [poste(5)];
  const un = (v: string) => lirePrixSaisis(postes, [["lu", LE], ["price_2-5", v]], LE);
  assert.deepEqual(un("0.12345"), { error: "Prix de la position 1.5 : 4 décimales au plus (par exemple 0.0245)." });
  assert.deepEqual(un("0.0245"), { prices: new Map([[0, 0.0245]]) });
  assert.deepEqual(un("1'250.5"), { prices: new Map([[0, 1250.5]]) });
  assert.match((un("-3") as { error: string }).error, /^Prix invalide pour la position 1\.5/);
  assert.match((un("abc") as { error: string }).error, /^Prix invalide/);
});

test("passage au navigateur, point 1 : une seule limite pour un prix unitaire — la saisie, la bibliothèque et le remplissage concordent", async () => {
  const { lirePrix } = await import("./saisie");
  const { PRIX_UNITAIRE_MAX } = await import("./numbers");
  const { readFileSync } = await import("node:fs");
  assert.equal(PRIX_UNITAIRE_MAX, 10_000_000);
  const p = { position: "281.2", row: 2 };
  assert.deepEqual(lirePrix(p, "10000000"), { prix: 10_000_000 });
  // 99 999 999 : accepté hier à la saisie, puis refusé au remplissage ; refusé maintenant à la saisie, avec la raison.
  assert.deepEqual(lirePrix(p, "99999999"), { error: "Prix trop élevé pour la position 281.2 : 10 000 000 CHF au plus par unité. Vérifiez le montant." });
  assert.deepEqual(lirePrix(p, "10000000.01"), { error: "Prix trop élevé pour la position 281.2 : 10 000 000 CHF au plus par unité. Vérifiez le montant." });
  // La même constante partout : aucune autre limite dans la saisie, le remplissage ni la bibliothèque.
  for (const f of ["src/estimates/saisie.ts", "src/estimates/remplir.ts", "src/estimates/library.ts"]) {
    const s = readFileSync(f, "utf8");
    assert.ok(s.includes("PRIX_UNITAIRE_MAX"), f);
    assert.ok(!/1_000_000_000|100_000_000/.test(s), f);
  }
});
