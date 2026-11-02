import type { Metadata } from "next";
import { buildAgendaEvents } from "@/agenda/events";
import { getCalendarToken } from "@/agenda/token";
import { getCompanyMarks } from "@/brand/company-marks";
import { addDays } from "@/documents/status";
import { isAdmin, requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { siteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { PageHeader } from "../page-header";
import { AgendaDays } from "./agenda-days";
import { SubscriptionCard } from "./subscription-card";

export const metadata: Metadata = { title: "Agenda" };

const DAYS = 60;

export default async function AgendaPage() {
  const { supabase, user } = await requireUser();
  const today = todayZurich();
  const [events, marks, token, base, canRegenerate] = await Promise.all([
    buildAgendaEvents(supabase, { from: today, to: addDays(today, DAYS) }),
    // Sceaux des entreprises (lettres avec voisines), pour les lignes et les lots « votre métier ».
    getCompanyMarks(),
    // Jeton lu avec le client admin (table réservée au serveur), créé à la première visite.
    getCalendarToken(createAdminClient()).catch(() => null),
    siteUrl(),
    isAdmin(supabase, user.id),
  ]);
  const subscriptionUrl = token && base ? `${base}/api/agenda.ics?token=${encodeURIComponent(token)}` : null;

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        title="Agenda"
        description={`Les ${DAYS} prochains jours : délais d'offre des appels d'offres pertinents, dates clés des dossiers, fins d'enquête, actions du suivi et documents à renouveler.`}
      />
      <AgendaDays events={events} today={today} days={DAYS} marks={marks} />
      <SubscriptionCard url={subscriptionUrl} canRegenerate={canRegenerate} />
    </div>
  );
}
