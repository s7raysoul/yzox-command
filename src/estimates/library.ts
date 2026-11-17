import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables, TablesInsert } from "@/lib/database.types";
import { supprimerDuStockage } from "@/lib/stockage";
import { parseSwissNumber, PRIX_UNITAIRE_MAX, PRIX_UNITAIRE_MAX_TEXTE } from "./numbers";
import { PRICE_LIST_COLUMNS, findHeader, readTable, type Table } from "./sheet";

type Client = SupabaseClient<Database>;

export const PRICE_BUCKET = "dossiers";
export const MAX_PRICE_FILE_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 5000;

export type PriceItem = Pick<Tables<"price_items">, "id" | "cfc" | "designation" | "unit" | "unit_price">;
type PriceInput = { cfc: string | null; designation: string; unit: string | null; unit_price: number; notes: string | null };

/** Contrôle d'un article saisi ou importé. */
export function checkPriceItem(input: {
  cfc?: string | null;
  designation?: string | null;
  unit?: string | null;
  unit_price?: string | number | null;
  notes?: string | null;
}): { value: PriceInput } | { error: string } {
  const designation = (input.designation ?? "").trim().replace(/\s+/g, " ");
  const cfc = (input.cfc ?? "").trim();
  const unit = (input.unit ?? "").trim();
  const notes = (input.notes ?? "").trim();
  const price = parseSwissNumber(input.unit_price ?? "");
  if (!designation) return { error: "La désignation est obligatoire." };
  if (designation.length > 500) return { error: "La désignation est trop longue (500 caractères au maximum)." };
  if (cfc.length > 30) return { error: "Le code CFC est trop long (30 caractères au maximum)." };
  if (unit.length > 20) return { error: "L'unité est trop longue (20 caractères au maximum)." };
  if (notes.length > 1000) return { error: "Les notes sont trop longues (1000 caractères au maximum)." };
  if (price === null) return { error: "Le prix unitaire est obligatoire." };
  if (Number.isNaN(price) || price < 0) {
    return { error: "Prix unitaire invalide : indiquez un nombre en CHF, par exemple 45.50." };
  }
  if (price > PRIX_UNITAIRE_MAX) return { error: `Prix unitaire trop élevé : ${PRIX_UNITAIRE_MAX_TEXTE} au plus. Vérifiez le montant.` };
  return { value: { cfc: cfc || null, designation, unit: unit || null, unit_price: price, notes: notes || null } };
}

/** Lignes d'une liste de prix (CFC, Désignation, Unité, Prix unitaire, Notes), avec les numéros des lignes ignorées. */
export function parsePriceList(rows: Table) {
  const header = findHeader(rows, PRICE_LIST_COLUMNS);
  if ("error" in header) throw new Error(header.error);
  const { columns } = header;
  const cell = (row: string[], key: string) => (columns[key] === undefined ? "" : (row[columns[key]] ?? ""));

  const items: PriceInput[] = [];
  const ignored: number[] = [];
  let overLimit = 0;
  for (let r = header.row + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    if (!row.some((c) => c.trim())) continue;
    const checked = checkPriceItem({
      cfc: cell(row, "cfc"),
      designation: cell(row, "designation").slice(0, 500),
      unit: cell(row, "unit").slice(0, 20),
      unit_price: cell(row, "price"),
      notes: cell(row, "notes").slice(0, 1000),
    });
    if ("error" in checked) {
      ignored.push(r + 1);
      continue;
    }
    if (items.length >= MAX_IMPORT_ROWS) {
      overLimit++;
      continue;
    }
    items.push(checked.value);
  }
  return { items, ignored, overLimit };
}

/** Tous les articles d'une entreprise, par pages de 1000. */
export async function loadPriceItems(client: Client, companyId: string, max = 10_000) {
  const items: PriceItem[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await client
      .from("price_items")
      .select("id, cfc, designation, unit, unit_price")
      .eq("company_id", companyId)
      .order("cfc", { ascending: true, nullsFirst: false })
      .order("designation")
      .order("id")
      .range(from, Math.min(from + 999, max - 1));
    if (error) throw new Error("Lecture de la bibliothèque de prix impossible.");
    items.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return items;
}

function itemKey(i: { cfc: string | null; designation: string; unit: string | null; unit_price: number }) {
  return [i.cfc ?? "", i.designation.toLowerCase(), (i.unit ?? "").toLowerCase(), Number(i.unit_price)].join("|");
}

function lineList(lines: number[]) {
  return `${lines.slice(0, 8).join(", ")}${lines.length > 8 ? "…" : ""}`;
}

/**
 * Importe un fichier déposé dans le stockage (lu et supprimé avec la clé de service), puis écrit les articles
 * avec le client de l'utilisateur. « Remplacer » efface d'abord la bibliothèque ; sinon les lignes identiques
 * à un article existant ne sont pas ajoutées une deuxième fois.
 */
export async function importPriceFile(
  db: Client,
  admin: Client,
  { companyId, path, replace }: { companyId: string; path: string; replace: boolean },
): Promise<{ error?: string; message?: string }> {
  const storage = admin.storage.from(PRICE_BUCKET);
  try {
    const { data: blob, error: downloadError } = await storage.download(path);
    if (downloadError || !blob) return { error: "Fichier introuvable : déposez-le à nouveau." };
    if (blob.size > MAX_PRICE_FILE_BYTES) return { error: "Le fichier dépasse 5 Mo." };

    let parsed: ReturnType<typeof parsePriceList>;
    try {
      parsed = parsePriceList(await readTable(new Uint8Array(await blob.arrayBuffer()), path.split("/").pop() ?? ""));
    } catch (e) {
      return { error: (e as Error).message };
    }
    const { ignored, overLimit } = parsed;
    let { items } = parsed;
    if (items.length === 0) {
      return { error: `Aucune ligne utilisable${ignored.length > 0 ? ` (prix manquant ou invalide : lignes ${lineList(ignored)})` : ""}.` };
    }

    let duplicates = 0;
    if (replace) {
      const { error } = await db.from("price_items").delete().eq("company_id", companyId);
      if (error) return { error: "Remplacement de la bibliothèque impossible." };
    } else {
      const existing = new Set((await loadPriceItems(db, companyId)).map(itemKey));
      const fresh = items.filter((i) => !existing.has(itemKey(i)));
      duplicates = items.length - fresh.length;
      items = fresh;
    }

    let inserted = 0;
    for (let i = 0; i < items.length; i += 500) {
      const chunk: TablesInsert<"price_items">[] = items.slice(i, i + 500).map((item) => ({ ...item, company_id: companyId }));
      const { error } = await db.from("price_items").insert(chunk);
      if (error) return { error: `Import interrompu : ${inserted} lignes importées sur ${items.length}.` };
      inserted += chunk.length;
    }

    const s = (n: number) => (n > 1 ? "s" : "");
    return {
      message: [
        `${inserted} ligne${s(inserted)} importée${s(inserted)}${replace ? " (bibliothèque remplacée)" : ""}`,
        duplicates > 0 ? `${duplicates} déjà présente${s(duplicates)}` : "",
        ignored.length > 0 ? `${ignored.length} ignorée${s(ignored.length)} (prix manquant ou invalide : ligne${s(ignored.length)} ${lineList(ignored)})` : "",
        overLimit > 0 ? `${overLimit} au-delà de la limite de ${MAX_IMPORT_ROWS} lignes` : "",
      ]
        .filter(Boolean)
        .join(", ")
        .concat("."),
    };
  } finally {
    await supprimerDuStockage(storage, [path], "liste de prix lue : dépôt retiré");
  }
}
