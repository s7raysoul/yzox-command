import type { NextRequest } from "next/server";
import { download } from "@/app/api/devis/[quoteId]/load";
import { ACCEPT_LINK_INVALID, sentPdf } from "@/quotes/accept";

/** Même réponse pour un jeton inconnu et un devis supprimé ou modifié depuis l'envoi. */
function invalid() {
  return new Response(ACCEPT_LINK_INVALID, {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" },
  });
}

// PDF tel qu'il a été envoyé au client avec ce lien (gardé à l'envoi) : il ne dépend pas des réglages actuels de
// l'entreprise. Lu avec la clé de service, à partir du jeton seulement.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await sentPdf(token);
  if (!found) return invalid();
  return download(found.pdf, "application/pdf", "devis.pdf", found.fileName);
}
