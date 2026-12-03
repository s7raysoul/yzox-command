import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_ALERTES_ACCUEIL, lireMemoireAccueil } from "@/app/(app)/_alertes/etat";

// Mémoire de la carte des alertes de l'accueil (src/app/(app)/_alertes/etat.ts) : un cookie de cet appareil, posé ici par le
// serveur pour tenir longtemps (Safari efface au bout de 7 jours un cookie écrit par la page). Aucune lecture de la base ;
// le proxy ne laisse passer que les personnes connectées. null efface la mémoire.

const OPTIONS = {
  path: "/",
  maxAge: 34_560_000, // 400 jours, le plafond des navigateurs
  sameSite: "lax",
  httpOnly: true,
  // En local, le site est en http : un cookie « Secure » n'y serait pas gardé par tous les navigateurs.
  secure: process.env.NODE_ENV === "production",
} as const;

export async function POST(request: NextRequest) {
  // Seulement depuis les pages de l'application elle-même.
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return new NextResponse(null, { status: 403 });
  let valeur: unknown;
  try {
    valeur = ((await request.json()) as { valeur?: unknown })?.valeur;
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const memoire = lireMemoireAccueil(valeur);
  if (valeur !== null && memoire === null) return new NextResponse(null, { status: 400 });
  const reponse = new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  if (memoire === null) reponse.cookies.set(COOKIE_ALERTES_ACCUEIL, "", { ...OPTIONS, maxAge: 0 });
  else reponse.cookies.set(COOKIE_ALERTES_ACCUEIL, memoire, OPTIONS);
  return reponse;
}
