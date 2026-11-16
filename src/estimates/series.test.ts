import assert from "node:assert/strict";
import { test } from "node:test";
import { bordereauDEssai } from "./bordereau-essai";
import type { EstimatePosition } from "./positions";
import { RAISONS } from "./remplir";
import { reprendreLesPrixSaisis } from "./run";
import { lireSerie } from "./series";

// Les séries de prix gardées et le chiffrage tout seul (lot 4, base 20261116170000). Classeurs fabriqués, faux client, fausse
// tâche : aucun fichier réel, aucune base, aucun appel à l'IA.

test("série : un .xlsx qui se lit comme un bordereau est une série remplissable ; un PDF seulement si son nom le dit, jamais remplissable", async () => {
  const s = await lireSerie("Dossier.zip › Série de prix CFC 281.xlsx", await bordereauDEssai());
  assert.ok(s);
  assert.deepEqual([s.format, s.lisible, s.remplissable, s.raison, s.postes], ["xlsx", true, true, null, 6]);
  assert.equal(s.empreinte.length, 64);
  assert.equal(await lireSerie("Plan rez.pdf", new Uint8Array([37, 80, 68, 70])), null, "un plan n'est pas une série");
  assert.deepEqual(
    (({ lisible, remplissable, raison }) => ({ lisible, remplissable, raison }))((await lireSerie("Série de prix CFC 281.pdf", new Uint8Array([37, 80, 68, 70])))!),
    { lisible: false, remplissable: false, raison: RAISONS.pdf },
  );
  assert.equal(await lireSerie("Notes.docx", new Uint8Array([1])), null);
});

const poste = (row: number, designation: string, plus: Partial<EstimatePosition> = {}): EstimatePosition => ({
  row,
  feuille_rang: 2,
  position: `1.${row}`,
  designation,
  context: null,
  quantity: 2,
  unit: "m2",
  matched_item_id: null,
  item_label: null,
  unit_price: null,
  total: null,
  confidence: null,
  note: null,
  ...plus,
});

test("M4 : relancer un chiffrage reprend les prix saisis à la main sur le même poste (clé et désignation) ; les autres sont à revoir", () => {
  const avant = [poste(5, "[Essai] Chape", { unit_price: 41, edited: true }), poste(6, "[Essai] Plinthe", { unit_price: 9, edited: true }), poste(7, "[Essai] Faïence", { unit_price: 60 })];
  const apres = [poste(5, "[Essai] Chape", { unit_price: 38, confidence: "haute" }), poste(6, "[Essai] Plinthe bois"), poste(7, "[Essai] Faïence", { unit_price: 58 })];
  const r = reprendreLesPrixSaisis(avant, apres);
  assert.deepEqual([r.repris, r.aRevoir], [1, 1]);
  assert.deepEqual(r.positions.map((p) => [p.unit_price, p.edited ?? false, p.total]), [[41, true, 82], [null, false, null], [58, false, null]]);
});
