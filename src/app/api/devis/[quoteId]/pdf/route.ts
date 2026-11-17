import type { NextRequest } from "next/server";
import { buildQuotePdf } from "@/quotes/pdf";
import { download, loadQuoteDocument } from "../load";

// Même date depuis la page du devis et depuis l'aperçu (`?apercu=1`, gardé pour les liens) : celle de dateDuDevis.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const loaded = await loadQuoteDocument(quoteId);
  if ("response" in loaded) return loaded.response;
  return download(await buildQuotePdf(loaded.doc), "application/pdf", "devis.pdf", loaded.fileName("pdf"));
}
