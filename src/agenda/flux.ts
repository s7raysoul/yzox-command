import type { SupabaseClient } from "@supabase/supabase-js";
import { buildAgendaEvents } from "@/agenda/events";
import { buildIcs } from "@/agenda/ics";
import { readCalendarToken, tokenMatches } from "@/agenda/token";
import { companyMarksFrom } from "@/brand/company-marks-from";
import { NOM_APPLICATION } from "@/brand/nom";
import { filtrerEvenements, lireEntreprise } from "@/companies/choix";
import { addDays } from "@/documents/status";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";

// Flux d'abonnement (.ics) lu par les calendriers, sans session : le jeton secret du lien fait office d'accès
// (src/app/api/agenda.ics/route.ts). Sans jeton valable, la réponse est un simple 404, et rien d'autre n'est lu dans la base
// que le jeton lui-même. `entreprise` : le flux d'une seule entreprise active ; toute autre valeur reçoit le même 404.

type Admin = SupabaseClient<Database>;

function notFound() {
  return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

function unavailable(what: string, error: unknown) {
  // Erreur passagère : les calendriers gardent les événements déjà reçus.
  console.error(`Agenda .ics${what} :`, error instanceof Error ? error.message : error);
  return new Response("Erreur temporaire", { status: 503, headers: { "Retry-After": "900" } });
}

export async function fluxDeLAgenda(admin: Admin, { token, entreprise: asked, appUrl }: { token: string | null; entreprise: string | null; appUrl: string }) {
  if (!token) return notFound();
  // Le jeton d'abord, seul : un lien faux ne fait lire rien d'autre (ni entreprises, ni agenda).
  let stored: string | null;
  try {
    stored = await readCalendarToken(admin);
  } catch (error) {
    return unavailable(" (jeton)", error);
  }
  if (!tokenMatches(token, stored)) return notFound();

  // Le lien filtré : les entreprises, lues une fois, puis passées à l'agenda (il ne les relit pas).
  const companies = asked === null ? null : await admin.from("companies").select("id, name, cfc_codes, is_active, mark_letters").order("name");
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
  const body = entreprise ? buildIcs(filtrerEvenements(events, entreprise), { appUrl, nom: entreprise.nom }) : buildIcs(events, { appUrl });
  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${NOM_APPLICATION.toLowerCase()}.ics"`,
      "Cache-Control": "private, max-age=900",
    },
  });
}
