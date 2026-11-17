import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import { displayPositions } from "./amounts";
import { quoteDocument } from "./document";
import type { QuotePosition } from "./positions";
import { buildQuoteXlsx } from "./xlsx";

function position(designation: string, quantity: number, unitPrice: number, total: number): QuotePosition {
  return { cfc: "224.0", designation, quantity, unit: "m2", matched_item_id: null, item_label: null, unit_price: unitPrice, total, confidence: null, source: null, note: null };
}

// MS 2026-002 de la base locale : « Façon de rives » enregistré 1283.34 (ancien arrondi), recalculé 1283.35 ; accepté en
// version 0 à 18'980.25 HT et 20'517.65 TTC.
const POSITIONS = [
  position("Couverture en tuiles plates à emboîtement", 236, 48, 11328),
  position("Lattage et contre-lattage", 236, 23.05, 5439.8),
  position("Faîtage", 18.2, 51.05, 929.11),
  position("Façon de rives", 25.9, 49.55, 1283.34),
];

const COMPANY = {
  name: "[Essai] Couverture SA",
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

const QUOTE = { number: "2026-002", title: "[Essai] Toiture", client_name: null, client_address: null, positions: POSITIONS, created_at: "2026-10-31T18:00:00Z" };

/** Colonne « Total CHF » de chaque ligne, par désignation (colonne B). */
async function totalsByLabel(buffer: Buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const cells = new Map<string, ExcelJS.CellValue>();
  workbook.getWorksheet("Devis")!.eachRow((row) => {
    const label = row.getCell(2).value;
    if (typeof label === "string") cells.set(label, row.getCell(6).value);
  });
  return cells;
}

test("Excel d'une version acceptée : les montants signés en valeurs, sans formule qui les recalcule", async () => {
  const printed = quoteDocument(COMPANY, QUOTE, null);
  const accepted = { version: 0, accepted_at: "2026-11-01T00:15:01Z", accepted_version: 0, accepted_net: 18980.25, accepted_gross: 20517.65, outcome_amount: 18980.25, total: 18980.25, positions: POSITIONS };
  const doc = { ...printed, positions: displayPositions(accepted), totals: { travaux: 18980.25, rabais: 0, net: 18980.25, vat: 1537.4, gross: 20517.65, escompte: null, missing: 0 }, frozen: true };
  const cells = await totalsByLabel(await buildQuoteXlsx(doc));
  assert.equal(cells.get("Façon de rives"), 1283.34);
  assert.equal(cells.get("Total hors TVA"), 18980.25);
  assert.equal(cells.get("TVA 8.1 %"), 1537.4);
  assert.equal(cells.get("Total TVA comprise"), 20517.65);
});

test("Excel d'un devis non accepté : des formules, un prix complété met tout à jour", async () => {
  const doc = quoteDocument(COMPANY, QUOTE, null);
  assert.equal(doc.frozen, false);
  const cells = await totalsByLabel(await buildQuoteXlsx(doc));
  const line = cells.get("Façon de rives") as ExcelJS.CellFormulaValue;
  assert.match(line.formula, /^IF\(E\d+="","",ROUND\(C\d+\*E\d+,2\)\)$/);
  // Le résultat en cache est le recalcul de la ligne (règle d'arrondi unique), le même que la formule.
  assert.equal(line.result, 1283.35);
  assert.match((cells.get("Total hors TVA") as ExcelJS.CellFormulaValue).formula, /^SUM\(F\d+:F\d+\)$/);
});

test("Excel avec rabais et escompte : travaux, rabais, HT par formules, mêmes montants que l'application ; sans eux, rien de plus", async () => {
  const avec = quoteDocument(COMPANY, { ...QUOTE, discount_kind: "pourcent", discount_value: 5, cash_discount_percent: 2, cash_discount_days: 10, intro_text: "Introduction (Essai)", terms_text: "Acompte (Essai)" }, null);
  const cells = await totalsByLabel(await buildQuoteXlsx(avec));
  assert.equal((cells.get("Total des travaux") as ExcelJS.CellFormulaValue).result, avec.totals.travaux);
  const rabais = cells.get("Rabais 5 %") as ExcelJS.CellFormulaValue;
  assert.match(rabais.formula, /^-MIN\(MAX\(F\d+,0\),ROUND\(F\d+\*5\/100\*20,0\)\/20\)$/);
  assert.equal(rabais.result, -avec.totals.rabais);
  assert.match((cells.get("Total hors TVA") as ExcelJS.CellFormulaValue).formula, /^F\d+\+F\d+$/);
  assert.ok([...cells.keys()].some((k) => k.startsWith("Escompte 2 % si payé dans les 10 jours : CHF ")));
  assert.ok(cells.has("Introduction (Essai)") && cells.has("Acompte (Essai)"));

  const sans = await totalsByLabel(await buildQuoteXlsx(quoteDocument(COMPANY, QUOTE, null)));
  assert.equal(sans.has("Total des travaux"), false);
  assert.equal([...sans.keys()].some((k) => k.startsWith("Rabais") || k.startsWith("Escompte")), false);
});

test("Excel : « m2 » s'écrit « m² » et « m3 » « m³ », comme sur la page du client et le PDF", async () => {
  const ligne = (unit: string) => ({ cfc: null, designation: `Poste ${unit} (Essai)`, quantity: 2, unit, matched_item_id: null, item_label: null, unit_price: 10, total: 20, confidence: null, source: null, note: null });
  const doc = quoteDocument(COMPANY, { ...QUOTE, positions: [ligne("m2"), ligne("m3"), ligne("pce")] }, null);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load((await buildQuoteXlsx(doc)) as unknown as ExcelJS.Buffer);
  const unites: unknown[] = [];
  workbook.getWorksheet("Devis")!.eachRow((row) => {
    if (String(row.getCell(2).value).startsWith("Poste ")) unites.push(row.getCell(4).value);
  });
  assert.deepEqual(unites, ["m²", "m³", "pce"]);
});

test("Excel : rabais en pour cent et options, la phrase du rabais sous les totaux, comme sur le PDF ; sinon le fichier reste le même", async () => {
  const option = { ...position("Plinthes (Essai)", 10, 20, 200), option: true };
  const lignes = async (q: Record<string, unknown>) => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await buildQuoteXlsx(quoteDocument(COMPANY, { ...QUOTE, ...q }, null))) as unknown as ExcelJS.Buffer);
    const textes: string[] = [];
    workbook.getWorksheet("Devis")!.eachRow((row) => {
      const v = row.getCell(2).value;
      if (typeof v === "string") textes.push(v);
    });
    return textes;
  };
  const avec = await lignes({ positions: [...POSITIONS, option], discount_kind: "pourcent", discount_value: 5 });
  const phrase = "Le rabais de 5 % s'applique aussi aux options choisies.";
  // Juste sous le total TVA comprise (pas d'escompte ici), avant le bloc des options.
  assert.equal(avec[avec.indexOf("Total sans option, TVA comprise") + 1], phrase);
  assert.ok(avec.indexOf(phrase) < avec.indexOf("Options proposées"));
  // Sans rabais en pour cent, ou sans option : aucune ligne de plus, les mêmes lignes qu'un devis sans rabais.
  const sansRabais = await lignes({ positions: [...POSITIONS, option] });
  const montant = await lignes({ positions: [...POSITIONS, option], discount_kind: "montant", discount_value: 100 });
  const sansOption = await lignes({ discount_kind: "pourcent", discount_value: 5 });
  for (const t of [sansRabais, montant, sansOption]) assert.equal(t.some((x) => x.includes("s'applique aussi aux options")), false);
  assert.deepEqual(avec.filter((x) => x !== phrase && !x.startsWith("Rabais") && x !== "Total des travaux"), sansRabais);
});
