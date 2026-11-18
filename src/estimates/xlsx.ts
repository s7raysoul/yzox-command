import ExcelJS from "exceljs";
import { formatDate } from "@/lib/format";
import { estimateTotal, type EstimatePosition } from "./positions";

export const ESTIMATE_NOTICE =
  "Prix indicatifs tirés de la bibliothèque de prix de l'entreprise : à valider par l'entreprise avant toute offre. Les positions sans prix sont à chiffrer.";

const HEADERS = ["Position", "Désignation", "Quantité", "Unité", "Prix unitaire CHF", "Total CHF", "Remarque"];
const AMOUNT = "#,##0.00";

function remark(p: EstimatePosition) {
  if (p.unit_price === null) return p.note ?? "Aucun prix correspondant dans la bibliothèque : à chiffrer.";
  const parts = [
    p.edited ? "Prix saisi ou modifié à la main" : null,
    p.item_label ? `Bibliothèque : ${p.item_label}${p.confidence ? ` (confiance ${p.confidence})` : ""}` : null,
    p.note,
  ];
  return parts.filter(Boolean).join(". ");
}

/**
 * Classeur Excel du chiffrage : en-tête (projet, entreprise, date, avertissement), une ligne par position, puis le TOTAL.
 * Les positions sans prix gardent leurs cellules de prix et de total vides : aucun prix n'est inventé.
 */
export async function buildEstimateXlsx({
  projectTitle,
  companyName,
  fileName,
  date,
  positions,
}: {
  projectTitle: string;
  companyName: string;
  fileName: string | null;
  date: string;
  positions: EstimatePosition[];
}) {
  const workbook = new ExcelJS.Workbook();
  // Fichier de chiffrage : un document de travail qui peut finir chez un tiers. Ses propriétés (« Auteur », « Modifié par »)
  // disent l'entreprise, jamais l'outil (règle du patron : rien de l'outil chez eux).
  workbook.creator = companyName;
  workbook.lastModifiedBy = companyName;
  const sheet = workbook.addWorksheet("Chiffrage");
  sheet.columns = [
    { width: 12 },
    { width: 60 },
    { width: 12 },
    { width: 9 },
    { width: 18 },
    { width: 18 },
    { width: 50 },
  ];

  sheet.addRow([`Aide au chiffrage — ${projectTitle}`]).font = { bold: true, size: 13 };
  sheet.addRow([`Entreprise : ${companyName}`]);
  sheet.addRow([`Établi le ${formatDate(date)}${fileName ? ` à partir de ${fileName}` : ""}`]);
  const notice = sheet.addRow([ESTIMATE_NOTICE]);
  notice.font = { italic: true, color: { argb: "FF9A3412" } };
  sheet.addRow([]);

  const header = sheet.addRow(HEADERS);
  header.font = { bold: true };
  header.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } };
    cell.border = { bottom: { style: "thin" } };
  });
  sheet.views = [{ state: "frozen", ySplit: header.number }];

  const first = header.number + 1;
  for (const p of positions) {
    const row = sheet.addRow([p.position ?? "", p.designation, p.quantity, p.unit ?? "", null, null, remark(p)]);
    const r = row.number;
    row.getCell(3).numFmt = "#,##0.###";
    if (p.unit_price !== null) {
      row.getCell(5).value = p.unit_price;
      row.getCell(6).value = { formula: `C${r}*E${r}`, result: p.total ?? undefined };
    } else {
      // Position à chiffrer par l'entreprise : prix et total laissés vides.
      row.eachCell({ includeEmpty: true }, (cell) => {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } };
      });
    }
    row.getCell(5).numFmt = AMOUNT;
    row.getCell(6).numFmt = AMOUNT;
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
    row.getCell(7).alignment = { wrapText: true, vertical: "top" };
  }

  const last = sheet.lastRow?.number ?? header.number;
  const totalRow = sheet.addRow(["TOTAL", "Total des positions chiffrées (hors positions sans prix)"]);
  totalRow.getCell(6).value = {
    formula: last >= first ? `SUM(F${first}:F${last})` : "0",
    result: estimateTotal(positions),
  };
  totalRow.getCell(6).numFmt = AMOUNT;
  totalRow.font = { bold: true };
  totalRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.border = { top: { style: "thin" } };
  });

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
