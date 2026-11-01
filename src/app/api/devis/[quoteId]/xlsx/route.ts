import type { NextRequest } from "next/server";
import { buildQuoteXlsx } from "@/quotes/xlsx";
import { download, loadQuoteDocument } from "../load";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const loaded = await loadQuoteDocument(quoteId, { presign: null });
  if ("response" in loaded) return loaded.response;
  return download(
    await buildQuoteXlsx(loaded.doc),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "devis.xlsx",
    loaded.fileName("xlsx"),
  );
}
