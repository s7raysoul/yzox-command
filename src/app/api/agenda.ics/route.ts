import type { NextRequest } from "next/server";
import { buildAgendaEvents } from "@/agenda/events";
import { buildIcs } from "@/agenda/ics";
import { readCalendarToken, tokenMatches } from "@/agenda/token";
import { companyMarksFrom } from "@/brand/company-marks-from";
import { NOM_APPLICATION } from "@/brand/nom";
import { filtrerEvenements, lireEntreprise } from "@/companies/choix";
import { addDays } from "@/documents/status";
import { todayZurich } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";

// Flux d'abonnement (.ics) lu par les calendriers, sans session : le jeton secret du lien fait office d'accès.
// Le proxy laisse passer ce seul chemin ; sans jeton valable, la réponse est un simple 404.
// `&entreprise=<uuid>` : le flux d'une seule entreprise active, proposé en second sur la page Agenda ; toute autre valeur
// reçoit le même 404 qu'un jeton faux.

function notFound() {
  return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

function unavailable(what: string, error: unknown) {
  // Erreur passagère : les calendriers gardent les événements déjà reçus.
  console.error(`Agenda .ics${what} :`, error instanceof Error ? error.message : error);
  return new Response("Erreur temporaire", { status: 503, headers: { "Retry-After": "900" } });
}

export async function GET(request: NextRequest) {
  const given = request.nextUrl.searchParams.get("token");
  const asked = request.nextUrl.searchParams.get("entreprise");
  const admin = createAdminClient();
  if (!given) return notFound();
  // Les entreprises du lien filtré sont lues en même temps que le jeton : aucune lecture en série de plus.
  const [stored, companies] = await Promise.all([
    readCalendarToken(admin),
    asked === null ? null : admin.from("companies").select("id, name, cfc_codes, is_active, mark_letters").order("name"),
  ]);
  if (!tokenMatches(given, stored)) return notFound();

  let entreprise: { id: string; cfcCodes: string[]; nom: string } | null = null;
  if (companies) {
    if (companies.error) return unavailable(" (entreprises)", companies.error.message);
    const rows = companies.data ?? [];
    const id = lireEntreprise(asked ?? undefined, rows.filter((c) => c.is_active));
    const company = id ? rows.find((c) => c.id.toLowerCase() === id) : undefined;
    if (!company) return notFound();
    // Nom court du sceau (« MS Charpente »), le même que dans l'application.
    entreprise = { id: company.id, cfcCodes: company.cfc_codes, nom: companyMarksFrom(rows).get(company.id)?.short ?? company.name };
  }

  const today = todayZurich();
  let events;
  try {
    events = await buildAgendaEvents(
      admin,
      { from: addDays(today, -7), to: addDays(today, 180) },
      // Entreprises déjà lues pour le lien filtré : l'agenda ne les relit pas.
      companies?.data ? { companies: Promise.resolve(companies.data) } : {},
    );
  } catch (error) {
    return unavailable("", error);
  }
  const appUrl = process.env.APP_URL || request.nextUrl.origin;
  const body = entreprise
    ? buildIcs(filtrerEvenements(events, entreprise), { appUrl, nom: entreprise.nom })
    : buildIcs(events, { appUrl });
  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${NOM_APPLICATION.toLowerCase()}.ics"`,
      "Cache-Control": "private, max-age=900",
    },
  });
}
