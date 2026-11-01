import { FileClock } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Deadline } from "@/components/ui/deadline";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass } from "@/components/ui/panel";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { Deck } from "./deck";
import { longDay } from "./labels";
import { loadTriage, type KeptTender } from "./load";
import { ReadyTray } from "./ready-tray";

/** Appels d'offres gardés au tri, dont l'offre reste à préparer. */
function KeptTenders({ tenders, today }: { tenders: KeptTender[]; today: string }) {
  return (
    <Panel title="Appels d'offres retenus" description="L'offre se prépare depuis la fiche du projet." flush>
      <ul className={listClass}>
        {tenders.map((t) => (
          <li key={t.projectId} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center lg:px-6">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="line-clamp-2 font-medium text-fg">{t.heading}</p>
              <Meta>
                <MetaItem kind="place">{t.commune}</MetaItem>
                <Deadline date={t.deadline} label="Délai d'offre" today={today} />
              </Meta>
            </div>
            <ButtonLink href={`/projets/${t.projectId}#offres`} size="sm" icon={<FileClock aria-hidden />}>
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
  const data = await loadTriage(supabase, { reserve: reserve === "1" });
  const { lastSuccessAt } = data.collection;

  return (
    <Deck
      // Passer à la réserve (ou en revenir) ouvre un nouveau lot de cartes.
      key={data.reserve ? "reserve" : "jour"}
      cards={data.cards}
      reserve={data.reserve}
      today={data.today}
      dueCount={data.dueCount}
      reserveCount={data.reserveCount}
      decisionsToday={data.decisionsToday}
      readyCount={data.ready.filter((c) => c.status === "pret" || c.status === "a_imprimer").length}
      trayCount={data.ready.length}
      stale={data.collection.stale}
      lastCollection={lastSuccessAt ? longDay(todayZurich(new Date(lastSuccessAt)), data.today) : null}
      aside={
        <>
          <ReadyTray contacts={data.ready} />
          {data.tenders.length > 0 && <KeptTenders tenders={data.tenders} today={data.today} />}
        </>
      }
    />
  );
}
