import ExcelJS from "exceljs";
import { VAT_RATE } from "./positions";
import type { QuoteDocument } from "./document";
import { libelleRabais, phraseEscompte } from "./ecriture";
import { ligneRabaisOptions } from "./lignes-totaux";
import { uniteDuClient } from "./ecriture";

const HEADERS = ["CFC", "Désignation", "Quantité", "Unité", "Prix unitaire CHF", "Total CHF"];
const AMOUNT = "#,##0.00";
const MISSING_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } };

/**
 * Classeur Excel du devis : en-tête de l'entreprise, client, numéro, chantier et validité, une ligne par poste, puis total HT,
 * TVA et TTC, et les conditions de paiement.
 * Les totaux sont des formules : un prix complété dans le classeur met tout à jour. Les postes sans prix sont en jaune.
 * Version acceptée (`doc.frozen`) : les montants signés par le client, en valeurs. Une formule recalculerait les lignes
 * enregistrées avec l'ancien arrondi (MS 2026-002 : 1283.35 au lieu de 1283.34), et le total changerait selon que le logiciel
 * qui ouvre le fichier recalcule (Excel, Numbers) ou non (Aperçu).
 */
export async function buildQuoteXlsx(doc: QuoteDocument) {
  // Valeur d'un montant : la formule et son résultat, ou le montant seul pour une version acceptée.
  const amount = (formula: string, result: number | null): ExcelJS.CellValue =>
    doc.frozen ? result : { formula, result: result ?? "" };

  const workbook = new ExcelJS.Workbook();
  // Les propriétés du fichier disent l'entreprise : « Modifié par » aussi (sinon « Unknown », la valeur de la bibliothèque).
  workbook.creator = doc.companyName;
  workbook.lastModifiedBy = doc.companyName;
  const sheet = workbook.addWorksheet("Devis", { pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  sheet.columns = [{ width: 9 }, { width: 62 }, { width: 11 }, { width: 8 }, { width: 17 }, { width: 17 }];

  // Logo en haut à gauche, sur des lignes laissées vides (hauteur 56 px, proportions gardées).
  if (doc.logo) {
    const image = workbook.addImage({
      buffer: doc.logo.data as unknown as ExcelJS.Buffer,
      extension: doc.logo.format === "png" ? "png" : "jpeg",
    });
    // Dans un cadre de 240 × 56 px, sans déformer un logo très large.
    const scale = Math.min(240 / doc.logo.width, 56 / doc.logo.height);
    const width = Math.round(doc.logo.width * scale);
    const height = Math.round(doc.logo.height * scale);
    sheet.addImage(image, { tl: { col: 0, row: 0 }, ext: { width, height } });
    sheet.addRows([[], [], [], []]);
  }

  sheet.addRow([doc.companyName]).font = { bold: true, size: 12 };
  for (const line of doc.companyLines) sheet.addRow([line]);
  sheet.addRow([]);
  for (const line of doc.clientLines) sheet.addRow(["", line]);
  if (doc.clientLines.length > 0) sheet.addRow([]);
  sheet.addRow(["", doc.place]);
  sheet.addRow([]);
  sheet.addRow([`Devis n° ${doc.number}`]).font = { bold: true, size: 13 };
  // Sans chantier indiqué (le titre ne redit que le client), pas de ligne « Chantier » (décision du patron, 17.11.2026).
  if (doc.chantier) sheet.addRow([`Chantier : ${doc.chantier}`]);
  sheet.addRow([doc.validUntil]).font = { color: { argb: "FF57606A" } };
  // Introduction propre au devis, au-dessus des postes ; sans elle, rien.
  if (doc.intro) {
    sheet.addRow([]);
    sheet.addRow(["", doc.intro]).getCell(2).alignment = { wrapText: true, vertical: "top" };
  }
  if (doc.totals.missing > 0) {
    const legend = sheet.addRow([`Lignes en jaune : ${doc.totals.missing} poste${doc.totals.missing > 1 ? "s" : ""} à chiffrer, non compris dans le total.`]);
    legend.font = { italic: true, color: { argb: "FF9A3412" } };
  }
  sheet.addRow([]);

  const header = sheet.addRow(HEADERS);
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } };
    cell.border = { bottom: { style: "thin" } };
  });
  // À l'impression, les titres de colonnes se répètent sur chaque page (l'en-tête du devis, lui, défile).
  sheet.pageSetup.printTitlesRow = `${header.number}:${header.number}`;

  const first = header.number + 1;
  for (const p of doc.positions) {
    const row = sheet.addRow([p.cfc ?? "", p.designation, p.quantity, uniteDuClient(p.unit), p.unit_price, null]);
    const r = row.number;
    // « 12 » et non « 12. » pour une quantité entière.
    row.getCell(3).numFmt = Number.isInteger(p.quantity) ? "#,##0" : "#,##0.###";
    row.getCell(5).numFmt = AMOUNT;
    // Arrondi au centime, comme dans l'application et le PDF : les totaux sont les mêmes partout.
    row.getCell(6).value = amount(`IF(E${r}="","",ROUND(C${r}*E${r},2))`, p.total);
    row.getCell(6).numFmt = AMOUNT;
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
    if (p.unit_price === null) row.eachCell({ includeEmpty: true }, (cell) => (cell.fill = MISSING_FILL));
  }
  const last = sheet.lastRow?.number ?? header.number;
  const sum = last >= first ? `SUM(F${first}:F${last})` : "0";

  // Rabais (deuxième vague) : « Total des travaux », la ligne du rabais, puis le HT ; sans rabais, rien de plus qu'avant.
  const rabais = doc.remise.rabais;
  let netFormula = sum;
  let firstTotal: ExcelJS.Row | null = null;
  if (rabais) {
    const travaux = sheet.addRow(["", "Total des travaux"]);
    travaux.getCell(6).value = amount(sum, doc.totals.travaux);
    const ligneRabais = sheet.addRow(["", libelleRabais(rabais)]);
    // Pour cent des travaux arrondi aux 5 centimes, ou montant tapé ; jamais plus que les travaux (quoteTotals).
    const t = `F${travaux.number}`;
    ligneRabais.getCell(6).value = amount(
      rabais.sorte === "pourcent" ? `-MIN(MAX(${t},0),ROUND(${t}*${rabais.valeur}/100*20,0)/20)` : `-MIN(MAX(${t},0),${rabais.valeur})`,
      -doc.totals.rabais,
    );
    for (const row of [travaux, ligneRabais]) row.getCell(6).numFmt = AMOUNT;
    netFormula = `F${travaux.number}+F${ligneRabais.number}`;
    firstTotal = travaux;
  }
  const net = sheet.addRow(["", "Total hors TVA"]);
  net.getCell(6).value = amount(netFormula, doc.totals.net);
  const vat = sheet.addRow(["", `TVA ${(VAT_RATE * 100).toFixed(1)} %`]);
  // TVA arrondie aux 5 centimes, comme dans l'application.
  vat.getCell(6).value = amount(`ROUND(F${net.number}*${VAT_RATE}*20,0)/20`, doc.totals.vat);
  const gross = sheet.addRow(["", doc.options.length > 0 ? "Total sans option, TVA comprise" : "Total TVA comprise"]);
  gross.getCell(6).value = amount(`F${net.number}+F${vat.number}`, doc.totals.gross);
  gross.font = { bold: true };
  for (const row of [net, vat, gross]) row.getCell(6).numFmt = AMOUNT;
  (firstTotal ?? net).eachCell({ includeEmpty: true }, (cell) => (cell.border = { top: { style: "thin" } }));
  // Escompte : écrit sous le total, sans le changer.
  if (doc.totals.escompte) sheet.addRow(["", phraseEscompte(doc.totals.escompte)]).getCell(2).alignment = { wrapText: true, vertical: "top" };
  // Rabais en pour cent et options : il vaut aussi pour les options choisies (décision du patron du 17.11.2026), dit au même
  // endroit que sur le PDF et la page du client ; sinon rien ne change dans le fichier.
  const rabaisOptions = ligneRabaisOptions(doc.remise, doc.options.length);
  if (rabaisOptions) sheet.addRow(["", rabaisOptions]).getCell(2).alignment = { wrapText: true, vertical: "top" };

  // Options : bloc à part, hors du total ; le client les choisit en acceptant le devis en ligne.
  if (doc.options.length > 0) {
    sheet.addRow([]);
    sheet.addRow(["", "Options proposées"]).font = { bold: true };
    sheet.addRow(["", "Non comprises dans le total ci-dessus : le client choisit celles qu'il veut en acceptant le devis."]).font = {
      italic: true,
      color: { argb: "FF57606A" },
    };
    const firstOption = (sheet.lastRow?.number ?? 0) + 1;
    for (const p of doc.options) {
      const row = sheet.addRow([p.cfc ?? "", `Option : ${p.designation}`, p.quantity, uniteDuClient(p.unit), p.unit_price, null]);
      const r = row.number;
      row.getCell(3).numFmt = Number.isInteger(p.quantity) ? "#,##0" : "#,##0.###";
      row.getCell(5).numFmt = AMOUNT;
      row.getCell(6).value = amount(`IF(E${r}="","",ROUND(C${r}*E${r},2))`, p.total);
      row.getCell(6).numFmt = AMOUNT;
      row.getCell(2).alignment = { wrapText: true, vertical: "top" };
    }
    const lastOption = sheet.lastRow?.number ?? firstOption;
    const optionsTotal = sheet.addRow(["", "Total des options hors TVA"]);
    optionsTotal.getCell(6).value = amount(`SUM(F${firstOption}:F${lastOption})`, doc.optionsNet);
    optionsTotal.getCell(6).numFmt = AMOUNT;
    optionsTotal.font = { bold: true };
    optionsTotal.eachCell({ includeEmpty: true }, (cell) => (cell.border = { top: { style: "thin" } }));
  }

  if (doc.paymentTerms || doc.terms) {
    sheet.addRow([]);
    // Dans la colonne de la désignation, la plus large : un texte long passe à la ligne au lieu de déborder. Les conditions
    // propres au devis suivent celles de la fiche.
    for (const text of [doc.paymentTerms, doc.terms]) if (text) sheet.addRow(["", text]).getCell(2).alignment = { wrapText: true, vertical: "top" };
  }

  if (doc.signatory.length > 0) {
    sheet.addRow([]);
    sheet.addRow(["", doc.companyName]);
    for (const line of doc.signatory) sheet.addRow(["", line]);
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
