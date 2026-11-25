import ExcelJS from "exceljs";
import { unzipSync } from "fflate";
import mammoth from "mammoth";
import { PLAN_EXTENSIONS } from "@/quotes/limits";

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_UNZIPPED_BYTES = 150 * 1024 * 1024; // garde-fou contre les archives piégées
const MAX_TEXT_CHARS = 200_000; // par fichier Word/Excel/texte

export type FileReport = { name: string; size: number; used: boolean; note?: string };

/** Document prêt à être lu par l'IA : PDF tel quel, ou texte extrait. */
export type DossierDocument =
  | { name: string; kind: "pdf"; data: Buffer }
  | { name: string; kind: "text"; text: string };

type RawFile = { name: string; data: Uint8Array };

/** PDF ou image du dossier, gardé pour les devis sur plans ; son compte rendu reçoit la suite donnée. */
export type DossierPlanFile = RawFile & { report: FileReport };

function extension(name: string) {
  return name.toLowerCase().split(".").pop() ?? "";
}

/**
 * Certains ZIP (macOS, Windows) stockent les noms en UTF-8 sans le signaler : ils sont alors lus comme du latin-1
 * (« particuliÃ¨res »). On tente de les relire en UTF-8, et on garde l'original si le résultat n'est pas valide.
 */
function fixZipName(name: string) {
  if (!/[\u0080-ÿ]/.test(name)) return name;
  const decoded = Buffer.from(name, "latin1").toString("utf8");
  return decoded.includes("�") ? name : decoded;
}

/** Ce qui reste à décompresser pour tout le dépôt, partagé entre les ZIP et leurs ZIP imbriqués. */
type Budget = { reste: number };

export const ZIP_TROP_GROS = "archive trop volumineuse une fois décompressée";

/**
 * Déplie les ZIP (un niveau d'imbrication) et ignore les fichiers système. Garde-fou contre les archives piégées : la taille
 * décompressée annoncée de chaque fichier est comptée AVANT de le décompresser, sur un seul compteur pour tout le dépôt (ZIP
 * imbriqués compris) ; dès que le total dépasse MAX_UNZIPPED_BYTES, l'archive s'arrête là. fflate décompresse chaque fichier
 * dans un tampon de la taille annoncée, sans jamais l'agrandir : un fichier qui ment sur sa taille donne une erreur, jamais
 * plus de mémoire.
 */
function expandZips(files: RawFile[], reports: FileReport[], depth: number, budget: Budget): RawFile[] {
  const out: RawFile[] = [];
  for (const file of files) {
    if (extension(file.name) !== "zip") {
      out.push(file);
      continue;
    }
    if (depth > 1) {
      reports.push({ name: file.name, size: file.data.length, used: false, note: "ZIP imbriqué trop profondément" });
      continue;
    }
    try {
      const entries = unzipSync(file.data, {
        filter: (f) => {
          if (f.name.endsWith("/") || f.name.includes("__MACOSX") || f.name.split("/").pop()!.startsWith(".")) return false;
          const taille = Math.max(f.size, f.originalSize);
          if (taille > budget.reste) throw new Error(ZIP_TROP_GROS);
          budget.reste -= taille;
          return true;
        },
      });
      const inner = Object.entries(entries).map(([name, data]) => ({ name: `${file.name} › ${fixZipName(name)}`, data }));
      out.push(...expandZips(inner, reports, depth + 1, budget));
    } catch (e) {
      reports.push({ name: file.name, size: file.data.length, used: false, note: `ZIP illisible : ${(e as Error).message}` });
    }
  }
  return out;
}

/**
 * Texte d'une cellule Excel : résultat des formules, texte enrichi, texte des liens, dates (AAAA-MM-JJ, avec l'heure
 * si elle n'est pas minuit). Les cellules en erreur (#N/A…) donnent un texte vide.
 */
export function cellText(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return "";
    // ExcelJS lit les dates sans fuseau, en UTC.
    const iso = value.toISOString();
    return iso.slice(11, 16) === "00:00" ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
  }
  if (typeof value !== "object") return String(value);
  if ("result" in value) return cellText((value as { result: unknown }).result);
  if ("richText" in value && Array.isArray((value as { richText: unknown }).richText)) {
    return (value as { richText: { text?: unknown }[] }).richText.map((r) => cellText(r.text)).join("");
  }
  if ("text" in value) return cellText((value as { text: unknown }).text);
  if ("error" in value || "formula" in value || "sharedFormula" in value) return "";
  return String(value);
}

async function excelToText(data: Uint8Array) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(data) as unknown as ArrayBuffer);
  const parts: string[] = [];
  workbook.eachSheet((sheet) => {
    parts.push(`## Feuille : ${sheet.name}`);
    sheet.eachRow((row) => {
      const cells = Array.from((row.values as unknown[]).slice(1), cellText);
      if (cells.some((c) => c.trim())) parts.push(cells.join("\t"));
    });
  });
  return parts.join("\n");
}

function truncate(text: string) {
  return text.length > MAX_TEXT_CHARS ? `${text.slice(0, MAX_TEXT_CHARS)}\n[… texte tronqué]` : text;
}

/**
 * Transforme les fichiers déposés en documents lisibles par l'IA, avec un compte rendu par fichier, et met de côté les
 * PDF et images (ZIP dépliés) pour les devis sur plans.
 */
export async function prepareDocuments(uploads: RawFile[], { maxDecompresse = MAX_UNZIPPED_BYTES }: { maxDecompresse?: number } = {}) {
  const reports: FileReport[] = [];
  const documents: DossierDocument[] = [];
  const plans: DossierPlanFile[] = [];
  // Les fichiers qui peuvent être une série de prix (gardés à part : src/estimates/series.ts).
  const series: RawFile[] = [];

  for (const file of expandZips(uploads, reports, 0, { reste: maxDecompresse })) {
    const size = file.data.length;
    const ext = extension(file.name);
    let report: FileReport = { name: file.name, size, used: true };
    try {
      if (ext === "pdf") {
        documents.push({ name: file.name, kind: "pdf", data: Buffer.from(file.data) });
      } else if (ext === "docx") {
        const { value } = await mammoth.extractRawText({ buffer: Buffer.from(file.data) });
        documents.push({ name: file.name, kind: "text", text: truncate(value) });
      } else if (ext === "xlsx") {
        documents.push({ name: file.name, kind: "text", text: truncate(await excelToText(file.data)) });
      } else if (["txt", "csv", "md"].includes(ext)) {
        documents.push({ name: file.name, kind: "text", text: truncate(new TextDecoder().decode(file.data)) });
      } else {
        report = { name: file.name, size, used: false, note: "Format non lu (plans, images, anciens formats Office…)" };
      }
    } catch (e) {
      report = { name: file.name, size, used: false, note: `Illisible : ${(e as Error).message}` };
    }
    reports.push(report);
    if ((PLAN_EXTENSIONS as readonly string[]).includes(ext)) plans.push({ ...file, report });
    if (["xlsx", "xlsm", "xls", "csv", "pdf"].includes(ext)) series.push(file);
  }
  return { documents, reports, plans, series };
}
