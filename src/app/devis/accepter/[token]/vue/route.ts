import type { NextRequest } from "next/server";
import { isClientVisit, recordQuoteSignal, VIEW_INTERVAL_SECONDS } from "@/quotes/signals";

const COOKIE = "devis_vue";

// Balise de consultation envoyée par l'espace client après 3 secondes de page visible : les aperçus de liens et la
// plupart des robots n'exécutent pas la page. Le cookie, limité à ce lien, compte au plus une consultation par
// navigateur toutes les 30 minutes (en plus du garde-fou du navigateur). Réponse vide dans tous les cas.
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const response = new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
  if (request.cookies.get(COOKIE)) return response;
  if (!(await isClientVisit(request.headers.get("user-agent")))) return response;
  await recordQuoteSignal(token, "page");
  const secure = request.nextUrl.protocol === "https:" ? "; Secure" : "";
  response.headers.append(
    "Set-Cookie",
    `${COOKIE}=1; Max-Age=${VIEW_INTERVAL_SECONDS}; Path=/devis/accepter/${encodeURIComponent(token)}; HttpOnly; SameSite=Lax${secure}`,
  );
  return response;
}
