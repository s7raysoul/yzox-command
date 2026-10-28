import ExcelJS from "exceljs";
import { unzipSync } from "fflate";
import mammoth from "mammoth";

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_UNZIPPED_BYTES = 150 * 1024 * 1024; // garde-fou contre les archives piégées
const MAX_TEXT_CHARS = 200_000; // par fichier Word/Excel/texte

export type FileReport = { name: string; size: number; used: boolean; note?: string };

/** Document prêt à être lu par l'IA : PDF tel quel, ou texte extrait. */
export type DossierDocument =
  | { name: string; kind: "pdf"; data: Buffer }
  | { name: string; kind: "text"; text: string };

type RawFile = { name: string; data: Uint8Array };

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

/** Déplie les ZIP (un niveau d'imbrication) et ignore les fichiers système. */
function expandZips(files: RawFile[], reports: FileReport[], depth = 0): RawFile[] {
  const out: RawFile[] = [];
  let unzipped = 0;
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
        filter: (f) => !f.name.endsWith("/") && !f.name.includes("__MACOSX") && !f.name.split("/").pop()!.startsWith("."),
      });
      const inner = Object.entries(entries).map(([name, data]) => {
        unzipped += data.length;
        return { name: `${file.name} › ${fixZipName(name)}`, data };
      });
      if (unzipped > MAX_UNZIPPED_BYTES) throw new Error("archive trop volumineuse une fois décompressée");
      out.push(...expandZips(inner, reports, depth + 1));
    } catch (e) {
      reports.push({ name: file.name, size: file.data.length, used: false, note: `ZIP illisible : ${(e as Error).message}` });
    }
  }
  return out;
}

async function excelToText(data: Uint8Array) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(data) as unknown as ArrayBuffer);
  const parts: string[] = [];
  workbook.eachSheet((sheet) => {
    parts.push(`## Feuille : ${sheet.name}`);
    sheet.eachRow((row) => {
      const cells = (row.values as unknown[]).slice(1).map((v) => {
        if (v == null) return "";
        if (typeof v === "object" && "result" in (v as object)) return String((v as { result: unknown }).result ?? "");
        if (typeof v === "object" && "text" in (v as object)) return String((v as { text: unknown }).text ?? "");
        return String(v);
      });
      if (cells.some((c) => c.trim())) parts.push(cells.join("\t"));
    });
  });
  return parts.join("\n");
}

function truncate(text: string) {
  return text.length > MAX_TEXT_CHARS ? `${text.slice(0, MAX_TEXT_CHARS)}\n[… texte tronqué]` : text;
}

/** Transforme les fichiers déposés en documents lisibles par l'IA, avec un compte rendu par fichier. */
export async function prepareDocuments(uploads: RawFile[]) {
  const reports: FileReport[] = [];
  const documents: DossierDocument[] = [];

  for (const file of expandZips(uploads, reports)) {
    const size = file.data.length;
    const ext = extension(file.name);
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
        reports.push({ name: file.name, size, used: false, note: "Format non lu (plans, images, anciens formats Office…)" });
        continue;
      }
      reports.push({ name: file.name, size, used: true });
    } catch (e) {
      reports.push({ name: file.name, size, used: false, note: `Illisible : ${(e as Error).message}` });
    }
  }
  return { documents, reports };
}
