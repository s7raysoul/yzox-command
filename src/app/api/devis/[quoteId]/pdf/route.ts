import type { NextRequest } from "next/server";
import { buildQuotePdf } from "@/quotes/pdf";
import { download, loadQuoteDocument } from "../load";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const loaded = await loadQuoteDocument(quoteId);
  if ("response" in loaded) return loaded.response;
  return download(await buildQuotePdf(loaded.doc), "application/pdf", "devis.pdf", loaded.fileName("pdf"));
}
