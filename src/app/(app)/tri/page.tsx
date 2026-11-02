import { FileClock } from "lucide-react";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { Deadline } from "@/components/ui/deadline";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass } from "@/components/ui/panel";
import { Revele } from "@/components/ui/revele";
import { requireUser } from "@/lib/auth";
import { shortDate, todayZurich } from "@/lib/format";
import { displayHeading } from "@/lib/sentence-case";
import { getDayCounts } from "@/today/request";
import { Deck } from "./deck";
import { longDay } from "./labels";
import { loadTriage, type KeptTender } from "./load";
import { ReadyTray } from "./ready-tray";

export const metadata: Metadata = { title: "Tri des chantiers" };

/** Appels d'offres gardés au tri, dont l'offre reste à préparer. */
function KeptTenders({ tenders, today }: { tenders: KeptTender[]; today: string }) {
  return (
    <Panel title="Appels d'offres retenus" description="L'offre se prépare depuis la fiche du projet." flush>
      <ul className={listClass}>
        {tenders.map((t) => (
          <li key={t.projectId} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center lg:px-6">
            <div className="min-w-0 flex-1 space-y-1">
              {/* Titres simap souvent en capitales : casse de phrase à l'affichage, comme la carte du tri. */}
              <p className="line-clamp-2 font-medium text-fg">
                {displayHeading({ title: t.heading, description: null, nature: null, commune: t.commune })}
              </p>
              <Meta>
                <MetaItem kind="place">{t.commune}</MetaItem>
                <Deadline date={t.deadline} label="Délai d'offre" today={today} />
              </Meta>
            </div>
            <ButtonLink href={`/projets/${t.projectId}?depuis=tri#offres`} size="sm" icon={<FileClock aria-hidden />}>
              Préparer l&apos;offre
            </ButtonLink>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export default async function TriPage({ searchParams }: { searchParams: Promise<{ reserve?: string }> }) {
  const { reserve } = await searchParams;
  const { supabase } = await requireUser();
  // Décomptes du jour partagés avec la mise en page : le mètre et la pastille du Tri disent la même chose. S'ils échouent,
  // le tri reste possible (comme les pastilles à zéro de la mise en page) : le mètre s'en tient alors au lot affiché.
  const [data, counts] = await Promise.all([
    loadTriage(supabase, { reserve: reserve === "1" }),
    getDayCounts().catch((e: unknown) => {
      console.error("Décomptes du Tri impossibles :", e);
      return null;
    }),
  ]);
  const { lastSuccessAt } = data.collection;
  const lastDay = lastSuccessAt ? todayZurich(new Date(lastSuccessAt)) : null;

  return (
    <Revele>
      <Deck
        // Passer à la réserve (ou en revenir) ouvre un nouveau lot de cartes.
        key={data.reserve ? "reserve" : "jour"}
        cards={data.cards}
        reserve={data.reserve}
        today={data.today}
        decidedCount={counts?.triage_decided_today ?? data.decisionsToday.segments.length}
        dueCount={counts?.triage_due ?? data.cards.filter((c) => c.dueToday).length}
        reserveCount={counts?.triage_reserve ?? 0}
        decisionsToday={data.decisionsToday}
        // La chose « Tri » mise à part : ce qui reste à faire ailleurs dans la journée.
        otherCount={counts ? counts.gestures - (counts.toTriage > 0 ? 1 : 0) : 0}
        readyCount={data.ready.filter((c) => c.status === "pret" || c.status === "a_imprimer").length}
        trayCount={data.ready.length}
        stale={data.collection.stale}
        lastCollection={lastDay ? { long: longDay(lastDay, data.today), short: shortDate(lastDay, data.today) ?? lastDay } : null}
        aside={
          <>
            {/* Plateau vide : il renvoie aux brouillons qui peuvent partir (même décompte que la pastille « À valider »). */}
            <ReadyTray contacts={data.ready} sendableDrafts={counts?.drafts_sendable ?? 0} />
            {data.tenders.length > 0 && <KeptTenders tenders={data.tenders} today={data.today} />}
          </>
        }
      />
    </Revele>
  );
}
