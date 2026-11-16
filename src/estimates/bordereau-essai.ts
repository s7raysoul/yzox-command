import ExcelJS from "exceljs";

// Classeur d'essai pour les tests du bordereau (lecture fidèle, remplissage) : fabriqué ici, textes marqués « [Essai] ». Aucun
// fichier réel d'un adjudicateur dans le dépôt. Jamais importé par l'application.

/** Un bordereau d'essai : une page de garde, deux feuilles de CFC (la première protégée, cases de prix déverrouillées). */
export async function bordereauDEssai() {
  const wb = new ExcelJS.Workbook();
  wb.creator = "[Essai] Bureau d'architectes";
  wb.addWorksheet("Page de garde").addRow(["[Essai] Série de prix – Villa"]);
  const a = wb.addWorksheet("CFC 281");
  a.addRow(["[Essai] CFC 281 Revêtements de sol"]);
  a.addRow([]);
  a.addRow(["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "Montant"]);
  a.addRow(["281", "[Essai] Chapes et carrelages"]);
  const lignes: [string, string, number | string, string, unknown][] = [
    ["281.100", "[Essai] Chape ciment 60 mm", 120, "m2", null],
    ["281.200", "[Essai] Carrelage grès cérame", 118, "m2", null],
    ["281.300", "[Essai] Plinthes", 64, "m", { formula: "0" }],
    ["281.400", "[Essai] Travaux en régie", 10, "h", null],
    ["281.500", "[Essai] Installation de chantier", "fft", "", 250],
  ];
  for (const [pos, des, q, u, prix] of lignes) {
    const r = a.addRow([pos, des, q, u, prix, null]);
    r.getCell(6).value = { formula: `IF(ISNUMBER(C${r.number}),C${r.number}*E${r.number},E${r.number})` };
    if (pos !== "281.300") r.getCell(5).protection = { locked: false };
  }
  a.addRow(["281.600", "[Essai] Joints de dilatation (p.m.)", null, "m", null]).getCell(5).protection = { locked: false };
  a.addRow(["", "Total CFC 281", "", "", "", { formula: "SUM(F5:F10)" }]);
  await a.protect("[Essai]", { selectLockedCells: true, selectUnlockedCells: true });
  const b = wb.addWorksheet("CFC 282");
  b.addRow(["N°", "Libellé", "Qté", "Unité", "PU", "Prix total"]);
  b.addRow(["282.100", "[Essai] Faïence murale", 42, "m2", null, null]);
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

