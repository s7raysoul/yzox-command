import { ChartNoAxesColumn, ChevronDown, MessageSquareText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { companyMarksFrom, type CompanyMark } from "@/brand/company-marks-from";
import { getChoix } from "@/companies/choix-serveur";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { FormMessage } from "@/components/ui/field";
import { FilterTabs } from "@/components/ui/filter-tabs";
import { Meta } from "@/components/ui/meta";
import { Montant } from "@/components/ui/montant";
import { Mur, materialMask } from "@/components/ui/mur";
import { Panel, listClass } from "@/components/ui/panel";
import { Sceau } from "@/components/ui/sceau";
import { Stat, StatGrid } from "@/components/ui/stat";
import { formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import type { Database } from "@/lib/database.types";
import { formatRate, shortDate, todayZurich } from "@/lib/format";
import { withOrigin } from "@/lib/origins";
import { CANTONS, SOURCE_LABELS } from "@/lib/referentiels";
import { displayHeading } from "@/lib/sentence-case";
import { buildWall, companyLine, type WallWin } from "@/stats/wall";
import { PageHeader } from "../page-header";

export const metadata: Metadata = { title: "Statistiques" };

const PERIODS = [30, 90, 365] as const;
const DEFAULT_PERIOD = 90;
const LONGEST_PERIOD = PERIODS[PERIODS.length - 1];
// Première année de l'application : le mur ne remonte pas plus loin.
const FIRST_YEAR = 2025;

type StatRow = Database["public"]["Functions"]["outcome_stats"]["Returns"][number];
type TopRow = Database["public"]["Functions"]["outcome_top"]["Returns"][number];
type WallRowData = Database["public"]["Functions"]["won_wall"]["Returns"][number];
type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

const CANTON_LABELS: Record<string, string> = Object.fromEntries(CANTONS.map((c) => [c.code, c.label]));

// Les devis sur plans envoyés au client sont comptés comme une source à part (code donné par outcome_stats).
const STAT_SOURCE_LABELS: Record<string, string> = { ...SOURCE_LABELS, devis_plans: "Devis sur plans" };

function plural(count: number, one: string, many: string) {
  return `${formatCount(count)} ${count > 1 ? many : one}`;
}

/** Adresse de la page : l'année et la période gardées l'une avec l'autre, sans les valeurs par défaut. */
function statsHref(year: number, days: number, currentYear: number) {
  const params = new URLSearchParams();
  if (year !== currentYear) params.set("annee", String(year));
  if (days !== DEFAULT_PERIOD) params.set("periode", String(days));
  const query = params.toString();
  return query ? `/statistiques?${query}` : "/statistiques";
}

/** Compteurs calculés en base (fonctions SQL) : pas de limite de lignes. */
async function loadStats(supabase: Supabase, days: number) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  return Promise.all([
    supabase.rpc("outcome_stats", { p_since: since }),
    supabase.rpc("outcome_top", { p_since: since, p_dimension: "commune", p_limit: 10 }),
    supabase.rpc("outcome_top", { p_since: since, p_dimension: "architect", p_limit: 10 }),
  ]);
}

/** Affaires gagnées de chaque année depuis la première (won_wall, mêmes règles que « Gagné en novembre ») : peu de lignes. */
async function loadWalls(supabase: Supabase, years: number[]) {
  const results = await Promise.all(years.map((year) => supabase.rpc("won_wall", { p_year: year })));
  const error = results.some((r) => r.error);
  return { error, byYear: new Map(years.map((year, i) => [year, results[i].data ?? []])) };
}

/** Titres des envois gagnés en titre de projet affiché (displayHeading) ; les devis gardent leur titre. */
async function envoiHeadings(supabase: Supabase, rows: WallRowData[]) {
  const ids = [...new Set(rows.filter((r) => r.kind === "envoi" && r.project_id).map((r) => r.project_id))];
  if (ids.length === 0) return new Map<string, string>();
  const { data } = await supabase.from("projects").select("id, title, description, nature, commune, project_analyses(summary)").in("id", ids);
  return new Map((data ?? []).map((p) => [p.id, displayHeading(p)]));
}

function toWins(rows: WallRowData[], headings: Map<string, string>): WallWin[] {
  return rows.map((r) => ({
    month: r.month,
    kind: r.kind === "envoi" ? "envoi" : "devis",
    id: r.id,
    companyId: r.company_id,
    amount: Number(r.amount_ht),
    signed: r.signed,
    wonAt: r.won_at,
    title: (r.kind === "envoi" && r.project_id ? headings.get(r.project_id) : null) ?? r.title,
  }));
}

export default async function StatisticsPage({ searchParams }: { searchParams: Promise<{ periode?: string; annee?: string }> }) {
  const { periode, annee } = await searchParams;
  const { supabase } = await requireUser();
  const today = todayZurich();
  const currentYear = Number(today.slice(0, 4));
  const currentMonth = Number(today.slice(5, 7));
  const days = PERIODS.find((p) => String(p) === periode) ?? DEFAULT_PERIOD;
  // Année bornée de la première à l'année en cours ; toute autre valeur montre l'année en cours.
  const asked = /^\d{4}$/.test(annee ?? "") ? Number(annee) : NaN;
  const year = asked >= FIRST_YEAR && asked <= currentYear ? asked : currentYear;
  const years = Array.from({ length: Math.max(1, currentYear - FIRST_YEAR + 1) }, (_, i) => currentYear - i);

  const [[{ data: stats, error }, { data: communes }, { data: architects }], walls, { data: companies }, choix] = await Promise.all([
    loadStats(supabase, days),
    loadWalls(supabase, years),
    supabase.from("companies").select("id, name, mark_letters, cfc_codes, is_active").order("name"),
    // Le choix de l'appareil ne filtre pas cette page : elle compare les entreprises, et le dit quand une est choisie.
    getChoix(),
  ]);
  const marks = companyMarksFrom(companies ?? []);
  const materials = new Map([...marks].map(([id, mark]) => [id, mark.material]));

  const yearRows = walls.byYear.get(year) ?? [];
  // En janvier et février, le mur de l'année précédente reste lisible, replié sous celui de l'année en cours.
  const previousRows = year === currentYear && currentMonth <= 2 ? (walls.byYear.get(year - 1) ?? []) : [];
  const headings = await envoiHeadings(supabase, [...yearRows, ...previousRows]);
  const wins = toWins(yearRows, headings);
  const wall = buildWall(wins, { currentMonth: year === currentYear ? currentMonth : 12, materials });
  const previousWins = toWins(previousRows, headings);
  // Onglets d'année seulement quand une année précédente a des gains.
  const yearsWithWins = years.filter((y) => y === currentYear || y === year || (walls.byYear.get(y) ?? []).length > 0);
  const showYearTabs = yearsWithWins.length > 1;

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
      (acc, r) => ({ prepared: acc.prepared + r.prepared, sent: acc.sent + r.sent, replies: acc.replies + r.replies, won: acc.won + r.won, lost: acc.lost + r.lost }),
      { prepared: 0, sent: 0, replies: 0, won: 0, lost: 0 },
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
      <PageHeader
        title="Statistiques"
        description={
          choix ? (
            <>
              Ce qui est gagné cette année, puis le chemin de l&apos;envoi à la signature.
              <span className="mt-1 block text-small">Cette page compare les entreprises{"\u00a0"}: elle les montre toujours toutes.</span>
            </>
          ) : (
            "Ce qui est gagné cette année, puis le chemin de l'envoi à la signature."
          )
        }
      />

      <Panel
        title={`Le mur de ${year}`}
        description={`Une assise par mois, une pierre par affaire gagnée. Contour plein\u00a0: signé en ligne ; tireté\u00a0: noté gagné à la main. Montants hors taxes.`}
        flush
      >
        <div className="space-y-5 px-5 pt-2 pb-4 lg:px-6">
          {showYearTabs && (
            <FilterTabs
              label="Choisir l'année"
              tabs={yearsWithWins.map((y) => ({ href: statsHref(y, days, currentYear), label: String(y), active: y === year }))}
            />
          )}
          {walls.error && <FormMessage>Le mur n&apos;a pas pu être lu. Rechargez la page dans un instant.</FormMessage>}
          {wins.length > 0 ? (
            <Mur rows={wall} />
          ) : (
            !walls.error && (
              <p className="text-body text-muted">
                {year === currentYear ? "Rien encore cette année\u00a0: le mur monte avec vos signatures." : `Aucun chantier gagné en ${year}.`}
              </p>
            )
          )}
        </div>
        {wins.length > 0 && <WinList wins={wins} marks={marks} year={year} today={today} />}
      </Panel>

      {previousWins.length > 0 && (
        <details className="group min-w-0 rounded-panel border border-line bg-surface">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 lg:px-6 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-panel text-fg">Le mur de {year - 1}</h2>
            <ChevronDown className="shrink-0 text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
          </summary>
          <div className="border-t border-line px-5 py-4 lg:px-6">
            <Mur rows={buildWall(previousWins, { currentMonth: 12, materials })} />
          </div>
        </details>
      )}

      <ByCompany companies={companies ?? []} marks={marks} wins={wins} year={year} past={year !== currentYear} />

      <section aria-labelledby="envoi-signature" className="space-y-4">
        <div>
          <h2 id="envoi-signature" className="font-display text-panel text-fg">
            De l&apos;envoi à la signature
          </h2>
          <p className="mt-0.5 text-small text-muted">
            Brouillons préparés, envois et devis sur plans des {periodLabel}, avec la suite notée dans le suivi.
          </p>
        </div>
        <FilterTabs
          label="Choisir la période"
          tabs={PERIODS.map((p) => ({ href: statsHref(year, p, currentYear), label: p === 365 ? "12 mois" : `${p} jours`, active: p === days }))}
        />
        {error && <FormMessage>Les statistiques n&apos;ont pas pu être lues. Rechargez la page dans un instant.</FormMessage>}
        <StatGrid>
          <Stat label="Préparés" value={totals.prepared} />
          <Stat label="Envoyés" value={totals.sent} />
          <Stat label="Réponses" value={totals.replies} hint={`Taux de réponse : ${formatRate(totals.replies, totals.sent)}`} />
          <Stat label="Gagnés" value={totals.won} hint={`Taux de réussite : ${formatRate(totals.won, totals.won + totals.lost)}`} />
        </StatGrid>
      </section>

      {rows.length === 0 ? (
        !error && (
          <Panel>
            <EmptyState
              icon={<ChartNoAxesColumn aria-hidden />}
              title="Aucun brouillon sur la période"
              action={
                <>
                  {days < LONGEST_PERIOD && (
                    <ButtonLink href={statsHref(year, LONGEST_PERIOD, currentYear)} size="sm">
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
        // Les tableaux détaillés, repliés : seul un tableau défile en largeur, dans son cadre, jamais la page.
        <details className="group min-w-0">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-panel border border-line bg-surface px-5 py-3 transition-colors hover:bg-surface-2 lg:px-6 [&::-webkit-details-marker]:hidden">
            <h2 className="font-display text-panel text-fg">Détail par entreprise, par canton et par source</h2>
            <ChevronDown className="shrink-0 text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
          </summary>
          <div className="mt-6 space-y-6 lg:mt-8 lg:space-y-8">
            <StatsTable title="Par entreprise" column="Entreprise" rows={byDimension("company", (id) => companyNames.get(id) ?? "Entreprise")} />
            <StatsTable title="Par canton" column="Canton" rows={cantonRows} note={cantonNote} />
            <StatsTable title="Par source" column="Source" rows={byDimension("source", (code) => STAT_SOURCE_LABELS[code] ?? code)} />
            <div className="grid items-start gap-6 lg:grid-cols-2 lg:gap-8">
              <TopList title="Communes qui répondent le plus" rows={communes ?? []} />
              <TopList title="Architectes qui répondent le plus" rows={architects ?? []} />
            </div>
          </div>
        </details>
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

/** Les gains de l'année sous le mur, les plus récents d'abord : les pierres ne sont pas des cibles, ces lignes le sont. */
function WinList({ wins, marks, year, today }: { wins: WallWin[]; marks: Map<string, CompanyMark>; year: number; today: string }) {
  const sorted = [...wins].sort((a, b) => b.wonAt.localeCompare(a.wonAt) || b.id.localeCompare(a.id));
  return (
    <div className="border-t border-line">
      <h3 className="px-5 pt-4 pb-1 font-sans text-small font-medium text-muted lg:px-6">
        {sorted.length > 1 ? `Les ${formatCount(sorted.length)} affaires gagnées en ${year}` : `L'affaire gagnée en ${year}`}
      </h3>
      <ul className={listClass}>
        {sorted.map((win) => {
          const mark = marks.get(win.companyId);
          return (
            <li key={`${win.kind}:${win.id}`}>
              <Link
                href={withOrigin(`/gagne/${win.kind}/${win.id}`, "statistiques")}
                className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-x-3 px-5 py-3.5 transition-colors hover:bg-surface-2 sm:grid-cols-[1.5rem_minmax(0,1fr)_auto] lg:px-6"
              >
                {mark ? <Sceau letters={mark.letters} material={mark.material} size={24} className="mt-px" /> : <span />}
                <span className="min-w-0">
                  <span className="line-clamp-2 font-medium text-fg">{win.title}</span>
                  <Meta className="mt-0.5">
                    {mark && <span className="truncate">{mark.short}</span>}
                    <span>
                      {win.signed ? "Signé" : "Noté gagné"} le {shortDate(win.wonAt, today)}
                    </span>
                  </Meta>
                </span>
                <Montant value={win.amount} tax="HT" className="col-start-2 mt-1 text-fg sm:col-start-3 sm:row-start-1 sm:mt-0 sm:text-right" />
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * « Par entreprise » : les entreprises actives, et une inactive seulement si elle a gagné cette année ; barre hachurée de sa
 * matière, large en proportion de la plus grosse (rien à zéro).
 */
function ByCompany({
  companies,
  marks,
  wins,
  year,
  past,
}: {
  companies: { id: string; name: string; is_active: boolean }[];
  marks: Map<string, CompanyMark>;
  wins: WallWin[];
  year: number;
  /** Année passée : « Rien en 2025 » plutôt que « Rien encore cette année ». */
  past: boolean;
}) {
  const totals = new Map<string, { count: number; amount: number }>();
  for (const win of wins) {
    const current = totals.get(win.companyId) ?? { count: 0, amount: 0 };
    totals.set(win.companyId, { count: current.count + 1, amount: current.amount + win.amount });
  }
  const lines = companies
    .filter((c) => c.is_active || totals.has(c.id))
    .map((c) => ({ ...c, ...(totals.get(c.id) ?? { count: 0, amount: 0 }) }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, "fr"));
  if (lines.length === 0) return null;
  const max = Math.max(0, ...lines.map((l) => l.amount));

  return (
    <Panel title="Par entreprise" description={`Affaires gagnées en ${year}.`} flush>
      <ul className={listClass}>
        {lines.map((line) => {
          const mark = marks.get(line.id);
          const material = mark?.material ?? "generique";
          return (
            <li
              key={line.id}
              className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-5 py-3.5 sm:grid-cols-[1.5rem_minmax(0,15rem)_minmax(0,1fr)_auto] sm:gap-x-4 lg:px-6"
            >
              {mark ? <Sceau letters={mark.letters} material={mark.material} size={24} className="row-start-1" /> : <span />}
              <span className="col-start-2 row-start-1 truncate font-medium text-fg" title={line.name}>
                {line.name}
              </span>
              <span className="col-start-2 row-start-2 text-small text-muted sm:col-start-4 sm:row-start-1 sm:text-right">
                {past && line.count === 0 ? `Rien en ${year}` : companyLine(line.count, line.amount)}
              </span>
              {line.amount > 0 && max > 0 && (
                // Hachure verte de la matière (le gagné est vert), même masque que les pierres du mur ; à 12 px de haut, elle se lit
                // encore ; filet line-strong.
                <span
                  aria-hidden
                  className="relative col-start-2 row-start-3 mt-1 block h-3 min-w-1.5 overflow-hidden rounded-[2px] border border-line-strong sm:col-start-3 sm:row-start-1 sm:mt-0"
                  style={{ width: `${(line.amount / max) * 100}%` }}
                >
                  {material === "generique" ? (
                    <span className="absolute inset-0 bg-success opacity-20" />
                  ) : (
                    <span className="absolute inset-0 bg-success" style={materialMask(material)} />
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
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
          <table className="w-full min-w-[48rem] text-[15px] tabular-nums">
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
                  <td className="px-3 py-3 text-right text-fg-2">{formatCount(r.prepared)}</td>
                  <td className="px-3 py-3 text-right text-fg-2">{formatCount(r.sent)}</td>
                  <td className="px-3 py-3 text-right text-fg-2">{formatCount(r.replies)}</td>
                  <td className="px-3 py-3 text-right text-fg-2">{formatCount(r.quotes)}</td>
                  <td className={cn("px-3 py-3 text-right", r.won > 0 ? "font-medium text-success" : "text-fg-2")}>{formatCount(r.won)}</td>
                  <td className="px-3 py-3 text-right text-fg-2">{formatCount(r.lost)}</td>
                  <td className="px-3 py-3 text-right whitespace-nowrap text-fg-2">{formatRate(r.replies, r.sent)}</td>
                  <td className="px-3 py-3 text-right whitespace-nowrap text-fg-2">{formatRate(r.won, r.won + r.lost)}</td>
                  <td className="py-3 pr-5 pl-3 text-right text-fg lg:pr-6">
                    <Montant value={Number(r.won_amount)} tax="HT" />
                  </td>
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
                {r.won_amount > 0 && <Montant value={Number(r.won_amount)} tax="HT" size="s" className="block text-muted" />}
              </div>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}
