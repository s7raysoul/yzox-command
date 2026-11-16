import ExcelJS from "exceljs";
import { cellText } from "@/dossiers/files";

// Lecture des tableaux Excel et CSV : bibliothèque de prix et séries de prix d'appel d'offres.

const MAX_ROWS = 20_000;
const MAX_COLUMNS = 60;
const HEADER_SCAN_ROWS = 30;

/** Tableau lu ligne par ligne : la ligne i du tableau est la ligne i + 1 du fichier. */
export type Table = string[][];

function extension(name: string) {
  return name.toLowerCase().split(".").pop() ?? "";
}

/** Le texte d'une case ; une entrée vide des textes partagés (<si/>), qu'ExcelJS rend comme {}, est une case vide. */
function texteCase(value: unknown): string {
  if (value && typeof value === "object" && !(value instanceof Date) && Object.keys(value).length === 0) return "";
  return cellText(value);
}

/**
 * Le tableau d'une feuille ; une cellule fusionnée garde son texte seulement dans sa première case. coupee : une case non vide
 * au-delà de la ligne 20 000 ou de la 60ᵉ colonne, qui n'est pas lue.
 */
function tableDe(sheet: ExcelJS.Worksheet): { rows: Table; coupee: boolean } {
  const rows: Table = [];
  let coupee = false;
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: false }, (cell, column) => {
      const texte = cell.type === ExcelJS.ValueType.Merge ? "" : texteCase(cell.value).trim();
      if (rowNumber > MAX_ROWS || column > MAX_COLUMNS) {
        if (texte) coupee = true;
        return;
      }
      cells[column - 1] = texte;
    });
    if (rowNumber <= MAX_ROWS) rows[rowNumber - 1] = Array.from(cells, (c) => c ?? "");
  });
  return { rows: Array.from(rows, (r) => r ?? []), coupee };
}

async function chargerClasseur(data: Uint8Array) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(data) as unknown as ArrayBuffer);
  return workbook;
}

/** Première feuille qui contient des données (bibliothèque de prix). */
async function readXlsx(data: Uint8Array): Promise<Table> {
  const workbook = await chargerClasseur(data);
  for (const sheet of workbook.worksheets) {
    const table = tableDe(sheet).rows;
    if (table.some((r) => r.some(Boolean))) return table;
  }
  return [];
}

/** L'état d'une case lue dans le classeur (pour la remplir ensuite sans rien écraser). */
export type EtatCase = "vide" | "formule" | "nombre" | "texte" | "fusionnee";
export type InfoCase = {
  etat: EtatCase;
  verrouillee: boolean;
  /** Sur une colonne masquée. */
  masquee?: boolean;
  /** L'adjudicateur limite les valeurs de la case (validation des données). */
  validee?: boolean;
};

/**
 * Une feuille du classeur : son nom, son rang (1 pour la première), si elle est masquée, son tableau, l'état de chacune de
 * ses cases et si une ligne est masquée.
 */
export type Feuille = {
  nom: string;
  rang: number;
  masquee: boolean;
  rows: Table;
  /** Des cases non vides au-delà de la ligne 20 000 ou de la 60ᵉ colonne ne sont pas lues. */
  coupee: boolean;
  infoCase: (ligne: number, colonne: number) => InfoCase;
  ligneMasquee: (ligne: number) => boolean;
  /** La formule de la case (« C8*E8 », formule partagée traduite) ; null sans formule. */
  formuleCase: (ligne: number, colonne: number) => string | null;
  /** Le nombre de colonnes que couvre la case (fusion de cellules vers la droite) ; 1 sans fusion. */
  largeurCase: (ligne: number, colonne: number) => number;
};

function formuleDe(sheet: ExcelJS.Worksheet, ligne: number, colonne: number): string | null {
  const f = (sheet.getCell(ligne, colonne) as unknown as { formula?: unknown }).formula;
  return typeof f === "string" && f.trim() !== "" ? f.trim() : null;
}

function largeurDe(sheet: ExcelJS.Worksheet, ligne: number, colonne: number): number {
  const maitre = sheet.getCell(ligne, colonne);
  let n = 1;
  for (let c = colonne + 1; c <= MAX_COLUMNS; c++) {
    const suivante = sheet.getCell(ligne, c);
    if (!suivante.isMerged || suivante.master.address !== maitre.address) break;
    n++;
  }
  return n;
}

/** « E12 » pour la ligne 12, colonne 5 (1 pour A). */
export function referenceCase(ligne: number, colonne: number) {
  let lettres = "";
  for (let c = colonne; c > 0; c = Math.floor((c - 1) / 26)) lettres = String.fromCharCode(65 + ((c - 1) % 26)) + lettres;
  return `${lettres}${ligne}`;
}

function infoDe(sheet: ExcelJS.Worksheet, ligne: number, colonne: number): InfoCase {
  const cell = sheet.getCell(ligne, colonne);
  // Feuille protégée : une case est verrouillée sauf si son style la déverrouille (la règle d'Excel).
  const protegee = (sheet as unknown as { sheetProtection?: { sheet?: boolean } }).sheetProtection?.sheet;
  const verrouillee = Boolean(protegee) && cell.protection?.locked !== false;
  const masquee = sheet.getColumn(colonne).hidden === true;
  const validee = Boolean((cell as unknown as { dataValidation?: { type?: string } }).dataValidation?.type);
  const info = (etat: EtatCase): InfoCase => ({ etat, verrouillee, ...(masquee ? { masquee } : {}), ...(validee ? { validee } : {}) });
  if (cell.type === ExcelJS.ValueType.Merge) return info("fusionnee");
  if (cell.formula || (cell.value && typeof cell.value === "object" && ("formula" in cell.value || "sharedFormula" in cell.value))) return info("formule");
  if (typeof cell.value === "number") return info("nombre");
  // Une erreur tapée par l'adjudicateur (« #N/A ») n'est pas une case vide.
  if (cell.value && typeof cell.value === "object" && "error" in cell.value) return info("texte");
  return info(texteCase(cell.value).trim() === "" ? "vide" : "texte");
}

/**
 * Toutes les feuilles d'un classeur .xlsx ou .xlsm (série de prix d'un appel d'offres), ou l'unique feuille d'un CSV. Les
 * autres formats sont refusés avec un message en français (readTable).
 */
export async function readWorkbook(data: Uint8Array, fileName: string): Promise<Feuille[]> {
  const ext = extension(fileName);
  if (ext === "xlsx" || ext === "xlsm") {
    let workbook: ExcelJS.Workbook;
    try {
      workbook = await chargerClasseur(data);
    } catch {
      throw new Error("Fichier Excel illisible : enregistrez-le à nouveau au format .xlsx.");
    }
    return workbook.worksheets.map((sheet, i) => ({
      nom: sheet.name,
      rang: i + 1,
      masquee: sheet.state !== undefined && sheet.state !== "visible",
      ...tableDe(sheet),
      infoCase: (l, c) => infoDe(sheet, l, c),
      ligneMasquee: (l) => sheet.getRow(l).hidden === true,
      formuleCase: (l, c) => formuleDe(sheet, l, c),
      largeurCase: (l, c) => largeurDe(sheet, l, c),
    }));
  }
  const rows = await readTable(data, fileName);
  return [
    {
      nom: "CSV",
      rang: 1,
      masquee: false,
      rows,
      coupee: false,
      ligneMasquee: () => false,
      formuleCase: () => null,
      largeurCase: () => 1,
      infoCase: (l, c) => {
        const texte = rows[l - 1]?.[c - 1] ?? "";
        return { etat: texte === "" ? "vide" : "texte", verrouillee: false };
      },
    },
  ];
}

/** UTF-8, ou Windows-1252 (export Excel suisse) si le texte contient des caractères invalides. */
function decodeCsv(data: Uint8Array) {
  const utf8 = new TextDecoder("utf-8").decode(data);
  const text = utf8.includes("�") ? new TextDecoder("windows-1252").decode(data) : utf8;
  return text.replace(/^﻿/, "");
}

/** Séparateur le plus fréquent et le plus régulier sur les premières lignes : point-virgule, virgule ou tabulation. */
function detectDelimiter(text: string) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 5);
  let best = ";";
  let bestScore = 0;
  for (const delimiter of [";", "\t", ","]) {
    const counts = lines.map((l) => l.replace(/"[^"]*"/g, "").split(delimiter).length - 1);
    const min = Math.min(...counts);
    const score = min > 0 ? min * 10 + counts.reduce((a, b) => a + b, 0) / counts.length : 0;
    if (score > bestScore) {
      best = delimiter;
      bestScore = score;
    }
  }
  return best;
}

/** CSV avec guillemets (les guillemets doublés sont échappés, les retours à la ligne permis entre guillemets). */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): Table {
  const rows: Table = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.trim() === "") {
      quoted = true;
      field = "";
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field.trim());
      rows.push(row.slice(0, MAX_COLUMNS));
      row = [];
      field = "";
      if (rows.length >= MAX_ROWS) return rows;
    } else {
      field += ch;
    }
  }
  if (field || row.length) {
    row.push(field.trim());
    rows.push(row.slice(0, MAX_COLUMNS));
  }
  return rows;
}

/** Lit un fichier .xlsx ou .csv (les autres formats sont refusés avec un message en français). */
export async function readTable(data: Uint8Array, fileName: string): Promise<Table> {
  const ext = extension(fileName);
  if (ext === "xlsx" || ext === "xlsm") {
    try {
      return await readXlsx(data);
    } catch {
      throw new Error("Fichier Excel illisible : enregistrez-le à nouveau au format .xlsx.");
    }
  }
  if (ext === "csv" || ext === "txt") return parseCsv(decodeCsv(data));
  if (ext === "xls") throw new Error("Ancien format Excel (.xls) : enregistrez le fichier au format .xlsx.");
  throw new Error("Format non pris en charge : fichier Excel (.xlsx, .xlsm) ou CSV uniquement.");
}

/** En-tête comparable : minuscules, sans accents ni ponctuation. */
export function normalizeHeader(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type ColumnSpec = { key: string; label: string; pattern: RegExp; required?: boolean };

export const DESIGNATION = /^(designation|libelle|description|descriptif|texte|intitule|prestation|bezeichnung)\b/;
export const UNIT = /^(unite|unite de mesure|unit|u|um|ue|einheit)$/;

// Bibliothèque de prix : CFC, Désignation, Unité, Prix unitaire, et Notes (facultative).
export const PRICE_LIST_COLUMNS: ColumnSpec[] = [
  { key: "cfc", label: "CFC", pattern: /^(code |n |no )?(cfc|bkp)\b/ },
  { key: "designation", label: "Désignation", pattern: DESIGNATION, required: true },
  { key: "unit", label: "Unité", pattern: UNIT },
  // « Prix » seul convient, mais pas « Prix total » ni « Prix global ».
  { key: "price", label: "Prix unitaire", pattern: /^(prix unitaire|prix unit|p u|pu|tarif|einheitspreis|prix(?! (total|global)))\b/, required: true },
  { key: "notes", label: "Notes", pattern: /^(notes?|remarques?|commentaires?|observations?|sources?|bemerkung(en)?)\b/ },
];

export type HeaderMatch = { row: number; columns: Record<string, number> };

/**
 * Cherche la ligne d'en-tête dans les 30 premières lignes : la première qui contient toutes les colonnes obligatoires.
 * Une même colonne ne sert qu'une fois ; des en-têtes fusionnés répétés côte à côte ne comptent qu'une fois.
 */
export function findHeader(rows: Table, spec: ColumnSpec[]): HeaderMatch | { error: string } {
  const seen: string[] = [];
  for (let r = 0; r < Math.min(rows.length, HEADER_SCAN_ROWS); r++) {
    const cells = (rows[r] ?? []).map((c, i, all) => (i > 0 && c && c === all[i - 1] ? "" : normalizeHeader(c)));
    const columns: Record<string, number> = {};
    for (const column of spec) {
      const index = cells.findIndex((c, i) => c && column.pattern.test(c) && !Object.values(columns).includes(i));
      if (index >= 0) columns[column.key] = index;
    }
    if (spec.every((c) => !c.required || c.key in columns)) return { row: r, columns };
    if (seen.length < 12) {
      for (const c of rows[r] ?? []) if (c && c.length <= 40 && !seen.includes(c) && seen.length < 12) seen.push(c);
    }
  }
  const expected = spec.filter((c) => c.required).map((c) => `« ${c.label} »`).join(" et ");
  return {
    error: `Ligne d'en-tête introuvable : il faut au moins les colonnes ${expected}.${
      seen.length > 0 ? ` Textes trouvés en tête du fichier : ${seen.map((s) => `« ${s} »`).join(", ")}.` : " Le fichier semble vide."
    }`,
  };
}
