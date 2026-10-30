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

/** Première feuille qui contient des données ; une cellule fusionnée garde son texte seulement dans sa première case. */
async function readXlsx(data: Uint8Array): Promise<Table> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(data) as unknown as ArrayBuffer);
  for (const sheet of workbook.worksheets) {
    const rows: Table = [];
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber > MAX_ROWS) return;
      const cells: string[] = [];
      row.eachCell({ includeEmpty: false }, (cell, column) => {
        if (column > MAX_COLUMNS) return;
        cells[column - 1] = cell.type === ExcelJS.ValueType.Merge ? "" : cellText(cell.value).trim();
      });
      rows[rowNumber - 1] = Array.from(cells, (c) => c ?? "");
    });
    const table = Array.from(rows, (r) => r ?? []);
    if (table.some((r) => r.some(Boolean))) return table;
  }
  return [];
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
  if (ext === "xlsx") {
    try {
      return await readXlsx(data);
    } catch {
      throw new Error("Fichier Excel illisible : enregistrez-le à nouveau au format .xlsx.");
    }
  }
  if (ext === "csv" || ext === "txt") return parseCsv(decodeCsv(data));
  if (ext === "xls") throw new Error("Ancien format Excel (.xls) : enregistrez le fichier au format .xlsx.");
  throw new Error("Format non pris en charge : fichier Excel (.xlsx) ou CSV uniquement.");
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

export const DESIGNATION = /^(designation|libelle|description|texte|intitule|prestation|bezeichnung)\b/;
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
