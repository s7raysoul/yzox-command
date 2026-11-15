import { FileClock } from "lucide-react";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { Deadline } from "@/components/ui/deadline";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass } from "@/components/ui/panel";
import { Revele } from "@/components/ui/revele";
import { getChoix, getEntrepriseAppareil } from "@/companies/choix-serveur";
import { requireUser } from "@/lib/auth";
import { shortDate, todayZurich } from "@/lib/format";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { getDayCounts } from "@/today/request";
import { TRI_BATCH } from "@/triage/config";
import { grouperLiasses, triageAViser } from "@/triage/liasses";
import { Deck } from "./deck";
import { longDay } from "@/app/(app)/tri/labels";
import { loadTriage, type KeptTender } from "./load";
import { ReadyTray } from "./ready-tray";

export const metadata: Metadata = { title: "Tri des chantiers" };

/** Appels d'offres gardés au tri, dont l'offre reste à préparer. */
function KeptTenders({ tenders, today }: { tenders: KeptTender[]; today: string }) {
  return (
    <Panel title="Appels d'offres gardés" description="L'offre se prépare depuis la fiche du projet." flush>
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
                <Deadline date={t.deadline} label="Délai d'offre" passe="Délai d'offre passé" today={today} />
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

/** ?carte=<uuid>[,<uuid>…] : chantiers à mettre en tête de la pile (retirés d'un visa, « Voir » d'un installateur), 20 au plus. */
function readCartes(value: string | string[] | undefined) {
  const raw = (Array.isArray(value) ? value : [value ?? ""]).flatMap((v) => v.split(","));
  return [...new Set(raw.map((id) => id.trim()).filter((id) => UUID_RE.test(id)))].slice(0, TRI_BATCH);
}

export default async function TriPage({ searchParams }: { searchParams: Promise<{ reserve?: string; carte?: string | string[] }> }) {
  const { reserve, carte } = await searchParams;
  const cartes = readCartes(carte);
  const [{ supabase }, appareil] = await Promise.all([requireUser(), getEntrepriseAppareil()]);
  // Décomptes du jour partagés avec la mise en page : le mètre et la pastille du Tri disent la même chose. S'ils échouent,
  // le tri reste possible (comme les pastilles à zéro de la mise en page) : le mètre s'en tient alors au lot affiché.
  // La file part sur l'entreprise du cookie, sans attendre la lecture des entreprises (getChoix) ; un cookie périmé (rare,
  // effacé dès la première page) la fait relire pour toutes les entreprises.
  const [lue, counts, choix] = await Promise.all([
    loadTriage(supabase, { reserve: reserve === "1", cartes, entreprise: appareil }),
    getDayCounts().catch((e: unknown) => {
      console.error("Décomptes du Tri impossibles :", e);
      return null;
    }),
    getChoix(),
  ]);
  const entreprise = choix?.id ?? null;
  const data = entreprise === appareil ? lue : await loadTriage(supabase, { reserve: reserve === "1", cartes, entreprise });
  const { lastSuccessAt } = data.collection;
  const lastDay = lastSuccessAt ? todayZurich(new Date(lastSuccessAt)) : null;
  // Le même calcul que la pastille de l'onglet, la barre latérale, l'accueil et l'alerte (triageAViser) ; sans décomptes, celui
  // de la file lue.
  const fileCounts = counts ?? {
    triage_due: data.file.due,
    triage_en_liasse: data.file.enLiasse,
    triage_liasses: data.file.liasses,
    triage_decided_cards_today: data.decisionsToday.segments.length,
  };
  const aViser = triageAViser(fileCounts);

  return (
    <Revele>
      <Deck
        // Passer à la réserve (ou en revenir) ouvre un nouveau lot de cartes, comme un autre choix d'entreprise : le lot est
        // un état local que refresh() ne remet pas à zéro. ?carte= le renouvelle sans tout remonter.
        key={`${data.reserve ? "reserve" : "jour"}-${choix?.id ?? "toutes"}`}
        cards={data.cards}
        cartes={cartes}
        reserve={data.reserve}
        today={data.today}
        decidedCount={counts?.triage_decided_cards_today ?? data.decisionsToday.segments.length}
        // La pile du jour (installateurs compris) : les chantiers des liasses à viser se décident d'un visa.
        dueCount={counts ? Math.max(0, counts.triage_due - counts.triage_en_liasse) : data.cards.filter((c) => c.dueToday).length}
        reserveCount={counts?.triage_reserve ?? 0}
        enLiasse={fileCounts.triage_en_liasse}
        liasses={grouperLiasses(data.liasses, new Set(cartes))}
        sceaux={data.sceaux}
        liasseCounts={{ due: fileCounts.triage_due, pile: aViser.pile, aViser }}
        decisionsToday={data.decisionsToday}
        dernierMotif={data.dernierMotif}
        // La chose « Tri » mise à part : ce qui reste à faire ailleurs dans la journée.
        otherCount={counts ? counts.gestures - (counts.toTriage > 0 ? 1 : 0) : 0}
        readyCount={data.ready.filter((c) => c.status === "pret" || c.status === "a_imprimer").length}
        trayCount={data.ready.length}
        stale={data.collection.stale}
        lastCollection={lastDay ? { long: longDay(lastDay, data.today), short: shortDate(lastDay, data.today) ?? lastDay } : null}
        entreprise={choix ? { id: choix.id, short: choix.short } : null}
        // Exact : chaque chantier du jour de l'entreprise est aussi un chantier du jour de toutes.
        ailleursDuJour={choix && counts?.toutes ? Math.max(0, counts.toutes.triage_due - counts.triage_due) : null}
        aside={
          <>
            {/* Plateau vide : il renvoie aux lettres ou aux questions qui peuvent partir (mêmes décomptes qu'« À valider »). */}
            <ReadyTray
              contacts={data.ready}
              brouillons={{ lettres: counts?.drafts_letters_ready ?? 0, questions: counts?.drafts_questions_ready ?? 0 }}
            />
            {data.tenders.length > 0 && <KeptTenders tenders={data.tenders} today={data.today} />}
          </>
        }
      />
    </Revele>
  );
}
