import { Building2, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { Revele } from "@/components/ui/revele";
import { Stakes } from "@/components/ui/stakes";
import { getChoix } from "@/companies/choix-serveur";
import { getProfile, requireUser } from "@/lib/auth";
import { shortDate, todayZurich } from "@/lib/format";
import { displayName } from "@/team/rules";
import { getDayPlan, getPlanCompanies } from "@/today/request";
import { ailleursTextes, longWeekday } from "@/today/rules";
import type { DayPlan } from "@/today/types";
import { AilleursRangee } from "./_accueil/ailleurs-rangee";
import { CollecteAVerifier } from "./_accueil/collecte-sheet";
import { DayDone } from "./_accueil/day-done";
import { Ensuite, type CompanyMarks } from "./_accueil/geste-row";
import { BarreMaintenant, HandledFocus } from "./_accueil/handled-button";
import { LastWinCard } from "./_accueil/last-win-card";
import { NewQuoteMenu } from "./_accueil/new-quote-menu";
import { NowCard } from "./_accueil/now-card";
import { WeekDeadlines, WeekDeadlinesSkeleton, loadWeekEvents } from "./_accueil/week-deadlines";

// Le modèle « %s — Yzox » de la mise en page ne s'applique pas à la page de son propre segment : titre entier.
export const metadata: Metadata = { title: { absolute: "Aujourd'hui — Erigo" } };

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Ce qui attend l'utilisateur, après la date (ordinateur) : le nombre de choses à faire de la liste affichée. */
function planSentence(count: number) {
  if (count === 0) return "Rien ne vous attend pour l'instant.";
  if (count === 1) return "Une chose à faire aujourd'hui.";
  return `${count} choses à faire aujourd'hui, la plus importante en premier.`;
}

/** Titre du téléphone, après la date : « 9 choses à faire. », « Une chose à faire. », « Rien ne vous attend. ». */
function countSentence(count: number) {
  if (count === 0) return "Rien ne vous attend.";
  if (count === 1) return "Une chose à faire.";
  return `${count} choses à faire.`;
}

/** « Collecte en retard : dernière le 28 oct. » ; sans aucune collecte réussie, on le dit. */
function staleCollection({ lastSuccessAt }: DayPlan["collection"], today: string) {
  if (!lastSuccessAt) return "Collecte en retard : aucune collecte réussie pour l'instant.";
  // « 28 oct. » finit déjà la phrase ; « 28 mai » non.
  const day = (shortDate(lastSuccessAt, today) ?? "").replace(/([^.])$/, "$1.");
  return `Collecte en retard : dernière le ${day}`;
}

/**
 * Accueil : le plan du jour, une file d'actions classée par l'argent et l'échéance. Téléphone : en-tête, Maintenant, Ensuite,
 * En jeu, Dernier chantier gagné, Cette semaine, et les boutons de Maintenant dans la barre du pouce. Ordinateur : Maintenant
 * et Ensuite à gauche (7 colonnes), En jeu, Dernier chantier gagné et Cette semaine à droite (5 colonnes), sans barre.
 * Avec une entreprise choisie sur l'appareil, tout est pour elle, et la rangée « Ailleurs » de l'en-tête dit ce qui attend
 * les autres, à un appui de « Toutes les entreprises ».
 */
export default async function HomePage() {
  const { supabase, user } = await requireUser();
  // Lancée tout de suite, attendue sous Suspense : l'agenda se lit pendant le plan du jour, pas après, avec les entreprises
  // que le plan lit de son côté (même lecture, partagée par le cache de la requête). Sans filtre : « Cette semaine » filtre
  // elle-même les échéances lues, pour ne pas attendre le choix de l'appareil.
  const weekToday = todayZurich();
  const weekEvents = loadWeekEvents(supabase, weekToday, getPlanCompanies());
  const [choix, plan, profile] = await Promise.all([
    // Choix de l'appareil : déjà lu par la mise en page (cache de la requête).
    getChoix(),
    // Un échec du calcul ne fait pas tomber la page : l'en-tête reste, avec un avis.
    getDayPlan().catch((error: unknown) => {
      console.error("Accueil : plan du jour", error);
      return null;
    }),
    getProfile(supabase, user.id),
  ]);
  // Toutes les entreprises (actives ou non), par nom : chacune peut établir un devis sur plans. Le plan les a déjà lues (une
  // seule lecture par accueil) ; elles ne sont relues que s'il a échoué.
  const marks: CompanyMarks = plan?.marks ?? new Map();
  const companies = plan
    ? [...plan.marks.values()].map(({ id, name }) => ({ id, name }))
    : ((await supabase.from("companies").select("id, name").order("name")).data ?? []);

  const today = plan?.today ?? weekToday;
  // Nom complet du profil (« Fabrice Sousa »), sinon le début de l'e-mail.
  const greetingName = capitalize(displayName(profile?.full_name, user.email));
  const [now, ...next] = plan?.gestures ?? [];
  const day = capitalize(longWeekday(today, today));
  const stale = plan?.collection.stale ? staleCollection(plan.collection, today) : null;
  // Rangée « Ailleurs » : seulement pour le plan d'une entreprise (pas de rangée si le plan du jour a échoué).
  const ailleurs = choix && plan?.ailleurs && plan.entreprise === choix.id ? ailleursTextes(choix.short, plan.ailleurs) : null;

  return (
    <Revele>
      <div className="space-y-4 lg:space-y-10">
        <header className="flex min-w-0 items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            {/* Un seul h1 : au téléphone la date et le nombre de choses à faire, à l'ordinateur « Bonjour » puis la date. */}
            <div className="flex min-w-0 items-start justify-between gap-3">
              <h1 className="font-display text-fg max-lg:text-[22px] max-lg:leading-7 lg:text-page">
                <span className="lg:hidden">
                  {day}.{plan && ` ${countSentence(plan.gestures.length)}`}
                </span>
                <span className="max-lg:hidden">Bonjour {greetingName}</span>
              </h1>
              {stale && <CollecteAVerifier text={stale} className="lg:hidden" />}
            </div>
            <p className="mt-1.5 text-body text-muted max-lg:hidden">
              <span className="text-fg-2">{day}.</span>
              {plan && ` ${planSentence(plan.gestures.length)}`}
            </p>
            {/* Sous le titre au téléphone (la phrase de la date y est masquée), sous la phrase de la date à l'ordinateur. */}
            {ailleurs && choix && <AilleursRangee textes={ailleurs} sceau={{ letters: choix.letters, material: choix.material }} />}
            {stale && (
              <Notice tone="warning" className="mt-3 max-lg:hidden">
                {stale}{" "}
                <Link href="/parametres#collecte" className="font-medium text-accent">
                  Voir les sources
                </Link>
              </Notice>
            )}
          </div>
          <NewQuoteMenu companies={companies} premiere={choix?.id ?? null} className="shrink-0 max-lg:hidden" />
        </header>

        {plan === null ? (
          <Notice tone="danger">Le plan du jour n&apos;a pas pu être calculé. Rechargez la page dans un instant.</Notice>
        ) : (
          <HandledFocus nowTitle={now?.title ?? null} keys={plan.gestures.map((g) => g.key)}>
            {/* En jeu est rendu deux fois : en rangées dans la colonne de gauche au téléphone, en colonne à droite sur ordinateur. */}
            <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-8">
              {/* Au téléphone, 16 px entre Maintenant et Ensuite : les choses à faire tiennent au-dessus de la barre du pouce. */}
              <div className="flex min-w-0 flex-col gap-4 lg:col-span-7 lg:gap-8">
                {plan.companiesCount === 0 ? (
                  <Panel>
                    <EmptyState
                      icon={<Building2 aria-hidden />}
                      title="Ajoutez vos entreprises"
                      action={
                        <ButtonLink href="/entreprises/nouvelle" variant="primary" icon={<Plus aria-hidden />}>
                          Ajouter une entreprise
                        </ButtonLink>
                      }
                    >
                      Leurs métiers et leurs cantons servent à trier les chantiers.
                    </EmptyState>
                  </Panel>
                ) : now ? (
                  // Clé de la chose à faire : la suivante repart d'une carte neuve, sans l'état « Marquer comme répondu » de la précédente.
                  <NowCard key={now.key} geste={now} today={today} />
                ) : (
                  <DayDone counts={plan.counts} nom={plan.entreprise ? (choix?.short ?? null) : null} />
                )}
                {plan.companiesCount > 0 && <Ensuite gestures={next} today={today} />}
                <Stakes stakes={plan.stakes} className="lg:hidden" />
              </div>

              <div className="flex min-w-0 flex-col gap-6 lg:col-span-5 lg:gap-8">
                <Stakes stakes={plan.stakes} layout="column" className="max-lg:hidden" />
                {plan.lastWin && <LastWinCard win={plan.lastWin} today={today} marks={marks} />}
                <Suspense fallback={<WeekDeadlinesSkeleton />}>
                  <WeekDeadlines
                    events={weekEvents}
                    today={weekToday}
                    marks={marks}
                    entreprise={choix ? { id: choix.id, cfcCodes: choix.cfcCodes } : null}
                  />
                </Suspense>
              </div>
            </div>
            {/* Barre du pouce en dernier enfant de la page, au téléphone seulement : les boutons de « Maintenant ». */}
            {plan.companiesCount > 0 && now && <BarreMaintenant key={now.key} geste={now} />}
          </HandledFocus>
        )}
      </div>
    </Revele>
  );
}
