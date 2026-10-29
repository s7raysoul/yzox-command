import Link from "next/link";
import { requireUser } from "@/lib/auth";
import type { Database } from "@/lib/database.types";
import { CANTONS, SOURCE_SHORT_LABELS } from "@/lib/referentiels";
import { formatChf } from "@/offers/outcomes";
import { PageHeader } from "../page-header";

const PERIODS = [30, 90, 365] as const;
const DEFAULT_PERIOD = 90;

type StatRow = Database["public"]["Functions"]["outcome_stats"]["Returns"][number];
type TopRow = Database["public"]["Functions"]["outcome_top"]["Returns"][number];

const CANTON_LABELS: Record<string, string> = Object.fromEntries(CANTONS.map((c) => [c.code, c.label]));

const percent = new Intl.NumberFormat("fr-CH", { style: "percent", maximumFractionDigits: 0 });

/** Taux affiché « — » quand il n'y a rien à comparer. */
function rate(count: number, total: number) {
  return total > 0 ? percent.format(count / total) : "—";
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

  const byDimension = (dimension: string, label: (key: string) => string) =>
    rows
      .filter((r) => r.dimension === dimension)
      .map((r) => ({ ...r, label: label(r.key) }))
      .sort((a, b) => a.label.localeCompare(b.label, "fr"));

  // Chaque brouillon appartient à une seule entreprise : la somme par entreprise donne le total.
  const totals = rows
    .filter((r) => r.dimension === "company")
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

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Résultats"
        title="Statistiques"
        description={`Brouillons préparés et envois des ${days} derniers jours, avec la suite notée dans le suivi.`}
      />

      <nav className="flex flex-wrap gap-2" aria-label="Choisir la période">
        {PERIODS.map((p) => (
          <Link
            key={p}
            href={p === DEFAULT_PERIOD ? "/statistiques" : `/statistiques?periode=${p}`}
            aria-current={p === days ? "page" : undefined}
            className={`rounded-full border px-3 py-1 text-sm ${
              p === days ? "border-accent bg-accent text-white" : "border-line-strong bg-surface text-fg-2 hover:border-muted"
            }`}
          >
            {p === 365 ? "12 mois" : `${p} jours`}
          </Link>
        ))}
      </nav>

      {error && (
        <p role="alert" className="rounded-xl border border-line bg-danger-soft px-4 py-3 text-sm text-danger">
          Statistiques indisponibles pour le moment.
        </p>
      )}

      <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi label="Envois" value={totals.sent.toLocaleString("fr-CH")} hint={`${totals.prepared.toLocaleString("fr-CH")} brouillons préparés`} />
        <Kpi label="Taux de réponse" value={rate(totals.replies, totals.sent)} hint={`${totals.replies} réponse${totals.replies > 1 ? "s" : ""}`} />
        <Kpi label="Affaires gagnées" value={totals.won.toLocaleString("fr-CH")} hint={`${totals.lost} perdue${totals.lost > 1 ? "s" : ""}`} />
        {/* Espace normal avant « CHF » : un grand montant passe à la ligne au lieu d'être coupé. */}
        <Kpi label="CHF gagnés" value={formatChf(totals.won_amount).replace(/\s+CHF$/, " CHF")} hint="Montants notés dans le suivi" highlight />
      </section>

      <StatsTable title="Par entreprise" rows={byDimension("company", (id) => companyNames.get(id) ?? "Entreprise")} />
      <StatsTable title="Par canton" rows={byDimension("canton", (code) => CANTON_LABELS[code] ?? code)} />
      <StatsTable title="Par source" rows={byDimension("source", (code) => SOURCE_SHORT_LABELS[code] ?? code)} />

      <section className="grid gap-6 lg:grid-cols-2">
        <TopList title="Communes qui répondent le plus" rows={communes ?? []} />
        <TopList title="Architectes qui répondent le plus" rows={architects ?? []} />
      </section>

      <p className="text-xs text-muted">
        Taux de réponse : envois avec une réponse, une visite, un devis ou une affaire gagnée, sur le total des envois. Taux de
        réussite : affaires gagnées sur les affaires conclues (gagnées et perdues).
      </p>
    </div>
  );
}

function Kpi({ label, value, hint, highlight }: { label: string; value: string; hint: string; highlight?: boolean }) {
  return (
    <div
      className={`min-w-0 rounded-2xl border p-4 sm:p-5 ${highlight ? "border-accent/40 bg-accent-soft" : "border-line bg-surface"}`}
    >
      <p className="truncate text-xs font-medium uppercase tracking-wider text-muted">{label}</p>
      <p
        className={`mt-2 text-xl leading-tight font-semibold tracking-tight break-words tabular-nums sm:text-3xl ${highlight ? "text-accent" : ""}`}
      >
        {value}
      </p>
      <p className="mt-1 text-xs text-muted">{hint}</p>
    </div>
  );
}

function StatsTable({ title, rows }: { title: string; rows: (StatRow & { label: string })[] }) {
  return (
    <section className="min-w-0 rounded-2xl border border-line bg-surface p-5">
      <h2 className="mb-3 text-sm font-semibold text-fg-2">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">Aucun brouillon sur la période.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs whitespace-nowrap text-muted">
                <th className="py-2 pr-3 font-medium">
                  <span className="sr-only">{title}</span>
                </th>
                <th className="px-2 py-2 text-right font-medium">Préparés</th>
                <th className="px-2 py-2 text-right font-medium">Envoyés</th>
                <th className="px-2 py-2 text-right font-medium">Réponses</th>
                <th className="px-2 py-2 text-right font-medium">Devis</th>
                <th className="px-2 py-2 text-right font-medium">Gagnés</th>
                <th className="px-2 py-2 text-right font-medium">Perdus</th>
                <th className="px-2 py-2 text-right font-medium">Taux de réponse</th>
                <th className="px-2 py-2 text-right font-medium">Taux de réussite</th>
                <th className="py-2 pl-2 text-right font-medium">CHF gagnés</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line tabular-nums">
              {rows.map((r) => (
                <tr key={r.key}>
                  <th scope="row" className="max-w-56 truncate py-2 pr-3 text-left font-medium">
                    {r.label}
                  </th>
                  <td className="px-2 py-2 text-right">{r.prepared}</td>
                  <td className="px-2 py-2 text-right">{r.sent}</td>
                  <td className="px-2 py-2 text-right">{r.replies}</td>
                  <td className="px-2 py-2 text-right">{r.quotes}</td>
                  <td className={`px-2 py-2 text-right ${r.won > 0 ? "font-medium text-success" : ""}`}>{r.won}</td>
                  <td className={`px-2 py-2 text-right ${r.lost > 0 ? "text-danger" : ""}`}>{r.lost}</td>
                  <td className="px-2 py-2 text-right">{rate(r.replies, r.sent)}</td>
                  <td className="px-2 py-2 text-right">{rate(r.won, r.won + r.lost)}</td>
                  <td className="py-2 pl-2 text-right font-medium">{formatChf(r.won_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function TopList({ title, rows }: { title: string; rows: TopRow[] }) {
  return (
    <section className="min-w-0 rounded-2xl border border-line bg-surface p-5">
      <h2 className="mb-2 text-sm font-semibold text-fg-2">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">Aucune réponse notée sur la période.</p>
      ) : (
        <ol className="divide-y divide-line">
          {rows.map((r, i) => (
            <li key={r.key} className="flex items-center justify-between gap-4 py-2.5">
              <div className="flex min-w-0 items-center gap-3">
                <span className="w-5 shrink-0 text-right text-xs text-faint tabular-nums">{i + 1}</span>
                <p className="truncate font-medium">{r.key}</p>
              </div>
              <div className="shrink-0 text-right text-sm">
                <p className="tabular-nums">
                  {r.won} gagnée{r.won > 1 ? "s" : ""} · {r.replies} réponse{r.replies > 1 ? "s" : ""}
                </p>
                {r.won_amount > 0 && <p className="text-xs text-muted tabular-nums">{formatChf(r.won_amount)}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
