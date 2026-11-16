import type { Metadata } from "next";
import { ailleursAgenda } from "@/agenda/ailleurs";
import { buildAgendaEvents } from "@/agenda/events";
import { getCalendarToken } from "@/agenda/token";
import { getCompanyMarks } from "@/brand/company-marks";
import { filtrerEvenements } from "@/companies/choix";
import { getChoix } from "@/companies/choix-serveur";
import { addDays } from "@/documents/status";
import { isAdmin, requireUser } from "@/lib/auth";
import { refusHorsEquipe } from "@/lib/equipe";
import { todayZurich } from "@/lib/format";
import { siteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { ailleursEcheances } from "@/today/rules";
import { PageHeader } from "../page-header";
import { AgendaDays } from "./agenda-days";
import { SubscriptionCard } from "./subscription-card";

export const metadata: Metadata = { title: "Délais" };

const DAYS = 60;
const NBSP = "\u00a0";
const CONTENU = "délais d'offre des appels d'offres pertinents, dates clés des dossiers, fins d'enquête, actions du suivi et documents à renouveler.";

export default async function AgendaPage() {
  const { supabase, user } = await requireUser();
  const today = todayZurich();
  const [all, marks, token, base, canRegenerate, choix] = await Promise.all([
    buildAgendaEvents(supabase, { from: today, to: addDays(today, DAYS) }),
    // Sceaux des entreprises (lettres avec voisines), pour les lignes et les lots « votre métier ».
    getCompanyMarks(),
    // Jeton lu avec le client admin (table réservée au serveur), créé à la première visite. Le lien ouvre tout l'agenda :
    // jamais montré (ni créé) pour un compte hors de l'équipe.
    refusHorsEquipe(supabase, user.id).then((refus) => (refus ? null : getCalendarToken(createAdminClient()))).catch(() => null),
    siteUrl(),
    isAdmin(supabase, user.id),
    // Choix de l'appareil (déjà lu par la mise en page) : l'agenda de cette entreprise, « autre métier » jugé pour elle seule.
    getChoix(),
  ]);
  const subscriptionUrl = token && base ? `${base}/api/agenda.ics?token=${encodeURIComponent(token)}` : null;
  const entreprise = choix && { id: choix.id, cfcCodes: choix.cfcCodes };
  const events = filtrerEvenements(all, entreprise);
  // Ce que le filtre cache, par la règle de « Cette semaine » (src/agenda/ailleurs.ts) : un lot replié en « Toutes » n'y est pas.
  const ailleurs = ailleursAgenda(all, entreprise);
  const ailleursLigne = ailleursEcheances(ailleurs.length, ailleurs.filter((e) => e.date === today).length, "jours60");

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        title="Délais"
        description={
          choix ? (
            <>
              {`Les ${DAYS} prochains jours pour ${choix.short}${NBSP}: ${CONTENU}`}
              {ailleursLigne && (
                <>
                  {" "}
                  {ailleursLigne.avant}
                  {/* Une échéance du jour, même ailleurs : le mot en rouge (seule part rouge de la phrase). */}
                  {ailleursLigne.rouge && <span className="font-medium text-danger">{ailleursLigne.rouge}</span>}
                  {ailleursLigne.apres}
                </>
              )}
            </>
          ) : (
            `Les ${DAYS} prochains jours : ${CONTENU}`
          )
        }
      />
      <AgendaDays events={events} today={today} days={DAYS} marks={marks} />
      <SubscriptionCard url={subscriptionUrl} canRegenerate={canRegenerate} entreprise={choix && { id: choix.id, short: choix.short }} />
    </div>
  );
}
