import type { NextRequest } from "next/server";
import { fluxDeLAgenda } from "@/agenda/flux";
import { createAdminClient } from "@/lib/supabase/admin";

// Flux d'abonnement (.ics) lu par les calendriers, sans session : le jeton secret du lien fait office d'accès.
// Le proxy laisse passer ce seul chemin ; sans jeton valable, la réponse est un simple 404 (src/agenda/flux.ts : le jeton est
// vérifié avant toute autre lecture de la base).
// `&entreprise=<uuid>` : le flux d'une seule entreprise active, proposé en second sur la page Agenda ; toute autre valeur
// reçoit le même 404 qu'un jeton faux.

export async function GET(request: NextRequest) {
  return fluxDeLAgenda(createAdminClient(), {
    token: request.nextUrl.searchParams.get("token"),
    entreprise: request.nextUrl.searchParams.get("entreprise"),
    appUrl: process.env.APP_URL || request.nextUrl.origin,
  });
}
