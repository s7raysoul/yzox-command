import type { NextRequest } from "next/server";
import { hoteUnique } from "@/lib/hotes";
import { reponseDeVerification } from "@/quotes/verification-domaine";

// Vérification de l'adresse des devis d'une entreprise (src/quotes/verification-domaine.ts) : répond au défi par la
// signature de l'application pour l'hôte où elle est appelée : seulement si host et chaque valeur de x-forwarded-host
// désignent ce même hôte (src/lib/hotes.ts). Ni session, ni base, ni nom de l'outil ; rien à indexer. Un défi mal formé,
// des hôtes mélangés ou douteux, ou un serveur sans clé reçoivent une réponse vide.
const ENTETES = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(request: NextRequest) {
  const hote = hoteUnique(request.headers);
  const reponse = hote ? reponseDeVerification(hote, request.nextUrl.searchParams.get("defi") ?? "") : null;
  if (!reponse) return new Response(null, { status: 404, headers: ENTETES });
  return new Response(reponse, { headers: { ...ENTETES, "Content-Type": "text/plain; charset=utf-8" } });
}
