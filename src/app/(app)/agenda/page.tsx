import { headers } from "next/headers";
import { buildAgendaEvents } from "@/agenda/events";
import { getCalendarToken } from "@/agenda/token";
import { addDays } from "@/documents/status";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { PageHeader } from "../page-header";
import { AgendaDays } from "./agenda-days";
import { SubscriptionCard } from "./subscription-card";

const DAYS = 60;

/** Adresse du site : APP_URL en production, sinon l'adresse de la requête (développement local). */
async function siteUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = (h.get("x-forwarded-proto") ?? "http").split(",")[0].trim();
  return host ? `${proto}://${host}` : "";
}

export default async function AgendaPage() {
  const { supabase } = await requireUser();
  const today = todayZurich();
  const [events, token, base] = await Promise.all([
    buildAgendaEvents(supabase, { from: today, to: addDays(today, DAYS) }),
    // Jeton lu avec le client admin (table réservée au serveur), créé à la première visite.
    getCalendarToken(createAdminClient()).catch(() => null),
    siteUrl(),
  ]);
  const subscriptionUrl = token && base ? `${base}/api/agenda.ics?token=${encodeURIComponent(token)}` : null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Échéances"
        title="Agenda"
        description={`Les ${DAYS} prochains jours : délais d'offre des appels d'offres pertinents, dates clés des dossiers, fins d'enquête, actions du suivi et documents à renouveler.`}
      />
      <AgendaDays events={events} today={today} days={DAYS} />
      <SubscriptionCard url={subscriptionUrl} />
    </div>
  );
}
