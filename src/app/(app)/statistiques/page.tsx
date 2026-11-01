import { ChartNoAxesColumn, MessageSquareText } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { FormMessage } from "@/components/ui/field";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { Panel, listClass } from "@/components/ui/panel";
import { Stat, StatGrid } from "@/components/ui/stat";
import { requireUser } from "@/lib/auth";
import type { Database } from "@/lib/database.types";
import { CANTONS, SOURCE_LABELS } from "@/lib/referentiels";
import { formatChf } from "@/offers/outcomes";
import { PageHeader } from "../page-header";

const PERIODS = [30, 90, 365] as const;
const DEFAULT_PERIOD = 90;
const LONGEST_PERIOD = PERIODS[PERIODS.length - 1];

type StatRow = Database["public"]["Functions"]["outcome_stats"]["Returns"][number];
type TopRow = Database["public"]["Functions"]["outcome_top"]["Returns"][number];

const CANTON_LABELS: Record<string, string> = Object.fromEntries(CANTONS.map((c) => [c.code, c.label]));

// Les devis sur plans envoyés au client sont comptés comme une source à part (code donné par outcome_stats).
const STAT_SOURCE_LABELS: Record<string, string> = { ...SOURCE_LABELS, devis_plans: "Devis sur plans" };

const percent = new Intl.NumberFormat("fr-CH", { style: "percent", maximumFractionDigits: 0 });

/** Taux affiché « — » quand il n'y a rien à comparer. */
function rate(count: number, total: number) {
  return total > 0 ? percent.format(count / total) : "—";
}

function plural(count: number, one: string, many: string) {
  return `${count.toLocaleString("fr-CH")} ${count > 1 ? many : one}`;
}

function periodHref(days: number) {
  return days === DEFAULT_PERIOD ? "/statistiques" : `/statistiques?periode=${days}`;
}

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

/** Compteurs calculés en base (fonctions SQL) : pas de limite de lignes. */
async function loadStats(supabase: Supabase, days: number) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  return Promise.all([
    supabase.rpc("outcome_stats", { p_since: since }),
    supabase.rpc("outcome_top", { p_since: since, p_dimension: "commune", p_limit: 10 }),
    supabase.rpc("outcome_top", { p_since: since, p_dimension: "architect", p_limit: 10 }),
    supabase.from("companies").select("id, name").order("name"),
  ]);
}

export default async function StatisticsPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  const { periode } = await searchParams;
  const { supabase } = await requireUser();
  const days = PERIODS.find((p) => String(p) === periode) ?? DEFAULT_PERIOD;
  const [{ data: stats, error }, { data: communes }, { data: architects }, { data: companies }] = await loadStats(supabase, days);
  const rows = stats ?? [];
  const companyNames = new Map((companies ?? []).map((c) => [c.id, c.name]));
  const periodLabel = days === 365 ? "12 derniers mois" : `${days} derniers jours`;

  const byDimension = (dimension: string, label: (key: string) => string) =>
    rows
      .filter((r) => r.dimension === dimension)
      .map((r) => ({ ...r, label: label(r.key) }))
      .sort((a, b) => a.label.localeCompare(b.label, "fr"));

  // Chaque envoi a une seule source (devis sur plans compris) et un message commun n'y compte qu'une fois : la somme par
  // source donne le total (par entreprise, chaque entreprise d'un message commun est comptée).
  const totals = rows
    .filter((r) => r.dimension === "source")
    .reduce(
      (acc, r) => ({
        prepared: acc.prepared + r.prepared,
        sent: acc.sent + r.sent,
        replies: acc.replies + r.replies,
        won: acc.won + r.won,
        lost: acc.lost + r.lost,
        won_amount: acc.won_amount + Number(r.won_amount),
      }),
      { prepared: 0, sent: 0, replies: 0, won: 0, lost: 0, won_amount: 0 },
    );
  // Les devis sur plans n'ont pas de canton : le tableau par canton le signale quand ses totaux s'en trouvent réduits.
  const cantonRows = byDimension("canton", (code) => CANTON_LABELS[code] ?? code);
  const cantonTotals = cantonRows.reduce((acc, r) => ({ prepared: acc.prepared + r.prepared, sent: acc.sent + r.sent }), { prepared: 0, sent: 0 });
  const cantonNote =
    cantonTotals.prepared !== totals.prepared || cantonTotals.sent !== totals.sent
      ? "Les devis sur plans ne figurent pas dans ce tableau : ils ne sont rattachés à aucun canton."
      : undefined;

  return (
    <div className="space-y-8 lg:space-y-10">
      <div className="space-y-5">
        <PageHeader title="Statistiques" description={`Brouillons préparés, envois et devis sur plans des ${periodLabel}, avec la suite notée dans le suivi.`} />
        <FilterTabs
          label="Choisir la période"
          tabs={PERIODS.map((p) => ({ href: periodHref(p), label: p === 365 ? "12 mois" : `${p} jours`, active: p === days }))}
        />
      </div>

      {error && <FormMessage>Les statistiques n&apos;ont pas pu être lues. Rechargez la page dans un instant.</FormMessage>}

      <StatGrid>
        <Stat label="Envois" value={totals.sent} hint={plural(totals.prepared, "préparé", "préparés")} />
        <Stat label="Taux de réponse" value={rate(totals.replies, totals.sent)} hint={plural(totals.replies, "réponse", "réponses")} />
        <Stat label="Affaires gagnées" value={totals.won} hint={plural(totals.lost, "perdue", "perdues")} />
        {/* Espace normal avant « CHF » : un grand montant passe à la ligne au lieu d'être coupé. */}
        <Stat label="Montant gagné" value={formatChf(totals.won_amount).replace(/\s+CHF$/, " CHF")} hint="Montants notés dans le suivi" />
      </StatGrid>

      {rows.length === 0 ? (
        !error && (
          <Panel>
            <EmptyState
              icon={<ChartNoAxesColumn aria-hidden />}
              title="Aucun brouillon sur la période"
              action={
                <>
                  {days < LONGEST_PERIOD && (
                    <ButtonLink href={periodHref(LONGEST_PERIOD)} size="sm">
                      Voir les 12 derniers mois
                    </ButtonLink>
                  )}
                  <ButtonLink href="/a-valider" size="sm">
                    Ouvrir « À valider »
                  </ButtonLink>
                </>
              }
            >
              {days < LONGEST_PERIOD ? "Choisissez une période plus longue, ou préparez" : "Préparez"} les brouillons des projets pertinents depuis la
              page « À valider ».
            </EmptyState>
          </Panel>
        )
      ) : (
        <>
          <StatsTable title="Par entreprise" column="Entreprise" rows={byDimension("company", (id) => companyNames.get(id) ?? "Entreprise")} />
          <StatsTable title="Par canton" column="Canton" rows={cantonRows} note={cantonNote} />
          <StatsTable title="Par source" column="Source" rows={byDimension("source", (code) => STAT_SOURCE_LABELS[code] ?? code)} />

          <div className="grid items-start gap-6 lg:grid-cols-2 lg:gap-8">
            <TopList title="Communes qui répondent le plus" rows={communes ?? []} />
            <TopList title="Architectes qui répondent le plus" rows={architects ?? []} />
          </div>
        </>
      )}

      <footer className="space-y-1 text-small text-muted">
        <p>Taux de réponse : envois avec une réponse, une visite, un devis ou une affaire gagnée, sur le total des envois.</p>
        <p>
          Devis sur plans : seuls les devis envoyés sont comptés ; le devis part de chez vous, seules une réponse, une visite ou une affaire
          gagnée comptent comme réponse.
        </p>
        <p>Taux de réussite : affaires gagnées sur les affaires conclues (gagnées et perdues).</p>
      </footer>
    </div>
  );
}

const NUMBER_COLUMNS = ["Préparés", "Envoyés", "Réponses", "Devis", "Gagnés", "Perdus", "Taux de réponse", "Taux de réussite", "Montant gagné"];

/** Tableau par dimension ; au téléphone, il défile dans son cadre et la première colonne reste visible. */
function StatsTable({
  title,
  column,
  rows,
  note,
}: {
  title: string;
  column: string;
  rows: (StatRow & { label: string })[];
  /** Précision affichée sous le tableau. */
  note?: string;
}) {
  return (
    <Panel title={title} flush>
      {rows.length === 0 ? (
        <p className="px-5 pb-3 text-small text-muted lg:px-6">Aucun brouillon sur la période.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-[15px] tabular-nums">
            <thead>
              <tr className="border-y border-line bg-surface-2 text-left align-bottom text-small whitespace-nowrap text-muted xl:whitespace-normal">
                <th scope="col" className="sticky left-0 bg-surface-2 py-2.5 pr-3 pl-5 font-medium lg:pl-6">
                  {column}
                </th>
                {NUMBER_COLUMNS.map((label, index) => (
                  <th
                    key={label}
                    scope="col"
                    className={cn("py-2.5 text-right font-medium", index === NUMBER_COLUMNS.length - 1 ? "pr-5 pl-3 lg:pr-6" : "px-3")}
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.key}>
                  <th scope="row" className="sticky left-0 max-w-56 truncate bg-surface py-3 pr-3 pl-5 text-left font-medium text-fg lg:pl-6">
                    {r.label}
                  </th>
                  <td className="px-3 py-3 text-right text-fg-2">{r.prepared}</td>
                  <td className="px-3 py-3 text-right text-fg-2">{r.sent}</td>
                  <td className="px-3 py-3 text-right text-fg-2">{r.replies}</td>
                  <td className="px-3 py-3 text-right text-fg-2">{r.quotes}</td>
                  <td className={cn("px-3 py-3 text-right", r.won > 0 ? "font-medium text-success" : "text-fg-2")}>{r.won}</td>
                  <td className={cn("px-3 py-3 text-right", r.lost > 0 ? "text-danger" : "text-fg-2")}>{r.lost}</td>
                  <td className="px-3 py-3 text-right text-fg-2">{rate(r.replies, r.sent)}</td>
                  <td className="px-3 py-3 text-right text-fg-2">{rate(r.won, r.won + r.lost)}</td>
                  <td className="py-3 pr-5 pl-3 text-right font-medium text-fg lg:pr-6">{formatChf(r.won_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {note && <p className="border-t border-line px-5 pt-3 pb-1 text-small text-muted lg:px-6">{note}</p>}
    </Panel>
  );
}

function TopList({ title, rows }: { title: string; rows: TopRow[] }) {
  return (
    <Panel title={title} flush>
      {rows.length === 0 ? (
        <EmptyState
          icon={<MessageSquareText aria-hidden />}
          title="Aucune réponse notée"
          className="py-8"
          action={
            <ButtonLink href="/suivi" size="sm">
              Ouvrir le suivi
            </ButtonLink>
          }
        >
          Notez les réponses reçues dans le suivi pour voir qui répond le plus.
        </EmptyState>
      ) : (
        <ol className={listClass}>
          {rows.map((r, i) => (
            <li key={r.key} className="flex items-center justify-between gap-4 px-5 py-3 lg:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <span className="w-5 shrink-0 text-right text-small text-muted tabular-nums">{i + 1}</span>
                <p className="truncate font-medium text-fg">{r.key}</p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-small text-fg-2 tabular-nums">
                  {plural(r.won, "gagnée", "gagnées")}, {plural(r.replies, "réponse", "réponses")}
                </p>
                {r.won_amount > 0 && <p className="text-small text-muted tabular-nums">{formatChf(r.won_amount)}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
