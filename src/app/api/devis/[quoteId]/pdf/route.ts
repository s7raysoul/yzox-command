import type { NextRequest } from "next/server";
import { buildQuotePdf } from "@/quotes/pdf";
import { download, loadQuoteDocument } from "../load";

export async function GET(request: NextRequest, { params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  // Depuis l'aperçu « Voir comme le client » : daté comme un envoi fait maintenant, comme la page qui y mène.
  const apercu = request.nextUrl.searchParams.get("apercu") === "1";
  const loaded = await loadQuoteDocument(quoteId, apercu ? { date: new Date() } : {});
  if ("response" in loaded) return loaded.response;
  return download(await buildQuotePdf(loaded.doc), "application/pdf", "devis.pdf", loaded.fileName("pdf"));
}
