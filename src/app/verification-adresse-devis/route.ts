import type { NextRequest } from "next/server";
import { hoteDeLaRequete } from "@/lib/hotes";
import { DEFI_RE, signatureDeVerification } from "@/quotes/verification-domaine";

// Vérification de l'adresse des devis d'une entreprise (src/quotes/verification-domaine.ts) : répond au défi par la
// signature de l'application pour l'hôte où elle est appelée. Ni session, ni base, ni nom de l'outil ; rien à indexer. Un
// défi mal formé, ou un serveur sans clé, reçoit une réponse vide.
const ENTETES = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(request: NextRequest) {
  const defi = request.nextUrl.searchParams.get("defi") ?? "";
  const hote = hoteDeLaRequete(request.headers);
  const signature = hote && DEFI_RE.test(defi) ? signatureDeVerification(hote, defi) : null;
  if (!signature) return new Response(null, { status: 404, headers: ENTETES });
  return new Response(signature, { headers: { ...ENTETES, "Content-Type": "text/plain; charset=utf-8" } });
}
