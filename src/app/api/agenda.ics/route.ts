import type { NextRequest } from "next/server";
import { buildAgendaEvents } from "@/agenda/events";
import { buildIcs } from "@/agenda/ics";
import { readCalendarToken, tokenMatches } from "@/agenda/token";
import { addDays } from "@/documents/status";
import { todayZurich } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";

// Flux d'abonnement (.ics) lu par les calendriers, sans session : le jeton secret du lien fait office d'accès.
// Le proxy laisse passer ce seul chemin ; sans jeton valable, la réponse est un simple 404.
export async function GET(request: NextRequest) {
  const given = request.nextUrl.searchParams.get("token");
  const admin = createAdminClient();
  if (!given || !tokenMatches(given, await readCalendarToken(admin))) {
    return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }

  const today = todayZurich();
  let events;
  try {
    events = await buildAgendaEvents(admin, { from: addDays(today, -7), to: addDays(today, 180) });
  } catch (error) {
    // Erreur passagère : les calendriers gardent les événements déjà reçus.
    console.error("Agenda .ics :", error instanceof Error ? error.message : error);
    return new Response("Erreur temporaire", { status: 503, headers: { "Retry-After": "900" } });
  }
  const appUrl = process.env.APP_URL || request.nextUrl.origin;
  return new Response(buildIcs(events, { appUrl }), {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="yzox-command.ics"',
      "Cache-Control": "private, max-age=900",
    },
  });
}
