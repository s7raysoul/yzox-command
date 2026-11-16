import ExcelJS from "exceljs";
import { strToU8, zipSync } from "fflate";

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


// Classeurs écrits à la main, en XML brut (repris des essais du relecteur, 16.11.2026) : pour les cas qu'ExcelJS n'écrit pas
// (textes partagés <si/>, cases sans adresse, préfixe x:, calcPr en deux balises, signature, styles de colonne…).

export type FeuilleXml = { nom: string; fichier: string; xml: string; etat?: string };
export const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
/** Styles : 0 ordinaire (verrouillé), 1 déverrouillé au format #,##0.00, 2 au format #,##0.00. */
export const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet ${NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyProtection="1"><protection locked="0"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`;

export function classeurXml(feuilles: FeuilleXml[], opts: { sst?: string; calcPr?: string; vue?: string; parties?: Record<string, string> } = {}) {
  const p: Record<string, Uint8Array> = {};
  p["[Content_Types].xml"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${feuilles.map((s) => `<Override PartName="/xl/worksheets/${s.fichier}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${opts.sst ? '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' : ""}</Types>`,
  );
  p["_rels/.rels"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  );
  p["xl/workbook.xml"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${NS}><bookViews><workbookView xWindow="0" yWindow="0" windowWidth="1000" windowHeight="1000"${opts.vue ?? "/>"}</bookViews><sheets>${feuilles.map((s, i) => `<sheet name="${s.nom}" sheetId="${i + 1}"${s.etat ? ` state="${s.etat}"` : ""} r:id="rIdS${i + 1}"/>`).join("")}</sheets>${opts.calcPr ?? '<calcPr calcId="191029"/>'}</workbook>`,
  );
  p["xl/_rels/workbook.xml.rels"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${feuilles.map((s, i) => `<Relationship Id="rIdS${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/${s.fichier}"/>`).join("")}<Relationship Id="rIdSt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${opts.sst ? '<Relationship Id="rIdSs" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>' : ""}</Relationships>`,
  );
  for (const s of feuilles) p[`xl/worksheets/${s.fichier}`] = strToU8(s.xml);
  p["xl/styles.xml"] = strToU8(STYLES);
  if (opts.sst) p["xl/sharedStrings.xml"] = strToU8(opts.sst);
  for (const [k, v] of Object.entries(opts.parties ?? {})) p[k] = strToU8(v);
  return zipSync(p);
}
/** Une case de texte (en ligne), une case de nombre. */
export const texte = (r: string, v: string, s?: number) => `<c r="${r}"${s !== undefined ? ` s="${s}"` : ""} t="inlineStr"><is><t>${v}</t></is></c>`;
export const nombre = (r: string, v: number, s?: number) => `<c r="${r}"${s !== undefined ? ` s="${s}"` : ""}><v>${v}</v></c>`;
export const feuilleXml = (lignes: string, apres = "", avant = "") => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${NS}>${avant}<sheetData>${lignes}</sheetData>${apres}</worksheet>`;
export const ligne = (r: number, cases: string, attributs = "") => `<row r="${r}"${attributs}>${cases}</row>`;
export const entete = (r = 1, cols = ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "Montant"]) =>
  ligne(r, cols.map((c, i) => texte(`${String.fromCharCode(65 + i)}${r}`, c)).join(""));
/** Un poste ordinaire sur la ligne r : n° 1.r, « [Essai] Poste r », 3 m2 (et des cases en plus). */
export const poste = (r: number, plus = "", designation = `[Essai] Poste ${r}`) =>
  ligne(r, texte(`A${r}`, `1.${r}`) + texte(`B${r}`, designation) + nombre(`C${r}`, 3) + texte(`D${r}`, "m2") + plus);

/** Pour les tests : le patron confirme l'aperçu, « Oui, c'est la bonne colonne » pour chaque feuille qui peut recevoir des prix,
 *  comme la base le garderait (estimates.confirmation). */
export function confirmerTout(
  apercu: { empreinte: string; feuilles: { rang: number; nom: string; remplissable: boolean }[] },
  lecture: { lue_le?: string } | null,
  reponse: (rang: number) => "oui" | "non" = () => "oui",
) {
  return {
    version: 1 as const,
    empreinte: apercu.empreinte,
    lecture_lue_le: lecture?.lue_le ?? null,
    feuilles: apercu.feuilles.filter((f) => f.remplissable).map((f) => ({ rang: f.rang, nom: f.nom, reponse: reponse(f.rang), par: "essai", le: "2026-11-16T10:00:00.000Z" })),
  };
}
