import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "@/lib/format";
import { CFC_LABELS, SOURCES } from "@/lib/referentiels";
import { CollectButton } from "./collect-button";

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

async function loadDashboard(supabase: Supabase) {
  const weekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const [companies, projectsTotal, projectsWeek, runs, sourceCounts] = await Promise.all([
    supabase.from("companies").select("id, name, cfc_codes, is_active").order("name"),
    supabase.from("projects").select("id", { count: "exact", head: true }),
    supabase.from("projects").select("id", { count: "exact", head: true }).gte("published_on", weekAgo),
    supabase
      .from("collector_runs")
      .select("source, status, finished_at, started_at, new_count, error")
      .order("started_at", { ascending: false })
      .limit(60),
    Promise.all(
      SOURCES.map(async (s) => {
        const { count } = await supabase.from("projects").select("id", { count: "exact", head: true }).eq("source", s.code);
        return [s.code, count ?? 0] as const;
      }),
    ),
  ]);

  // Projets pertinents des 7 derniers jours, par entreprise (comptés en base : pas de limite de lignes).
  const matchCounts = new Map(
    await Promise.all(
      (companies.data ?? []).map(async (c) => {
        const { count } = await supabase
          .from("project_matches")
          .select("project_id", { count: "exact", head: true })
          .eq("company_id", c.id)
          .gte("score", 2)
          .gte("published_on", weekAgo);
        return [c.id, count ?? 0] as const;
      }),
    ),
  );
  const totals = new Map<string, number>(sourceCounts);

  // Dernier passage par source (la liste est triée du plus récent au plus ancien).
  const lastRuns = new Map<string, NonNullable<typeof runs.data>[number]>();
  for (const run of runs.data ?? []) {
    if (!lastRuns.has(run.source)) lastRuns.set(run.source, run);
  }
  return { companies, projectsTotal, projectsWeek, lastRuns, matchCounts, totals };
}

export default async function DashboardPage() {
  const { supabase } = await requireUser();
  const { companies, projectsTotal, projectsWeek, lastRuns, matchCounts, totals } = await loadDashboard(supabase);

  const activeCompanies = (companies.data ?? []).filter((c) => c.is_active);

  const weekTotal = projectsWeek.count ?? 0;

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-accent">Vue d&apos;ensemble</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Tableau de bord</h1>
          <p className="mt-1 text-sm text-muted">Chantiers repérés en Suisse romande pour vos entreprises.</p>
        </div>
        <CollectButton />
      </header>

      <section className="grid gap-4 sm:grid-cols-3">
        <Stat label="Nouveaux projets" hint="7 derniers jours" value={weekTotal} href="/projets" highlight />
        <Stat label="Projets en base" hint="Toutes sources" value={projectsTotal.count ?? 0} href="/projets" />
        <Stat label="Entreprises actives" hint="Profils de ciblage" value={activeCompanies.length} href="/entreprises" />
      </section>

      <section className="grid gap-6 lg:grid-cols-5">
        <Panel title="Projets pertinents par entreprise" action={{ href: "/entreprises", label: "Gérer" }} className="lg:col-span-3">
          <ul className="divide-y divide-line">
            {activeCompanies.map((c) => {
              const count = matchCounts.get(c.id) ?? 0;
              return (
                <li key={c.id}>
                  <Link
                    href={`/projets?entreprise=${c.id}`}
                    className="-mx-2 flex items-center justify-between gap-4 rounded-lg px-2 py-3 transition-colors hover:bg-surface-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">{c.name}</p>
                      <p className="mt-0.5 truncate text-sm text-muted">
                        {c.cfc_codes.map((code) => CFC_LABELS[code] ?? `CFC ${code}`).join(" · ") || "Aucun métier défini"}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={`text-xl font-semibold tabular-nums ${count > 0 ? "text-fg" : "text-faint"}`}>{count}</p>
                      <p className="text-[11px] text-muted">cette semaine</p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel title="Sources de données" className="lg:col-span-2">
          <ul className="divide-y divide-line">
            {SOURCES.map((s) => {
              const run = lastRuns.get(s.code);
              const state = !s.authorized || !s.ready ? "off" : !run ? "idle" : run.status;
              const dot = { success: "bg-success", error: "bg-danger", running: "bg-accent animate-pulse", queued: "bg-accent", idle: "bg-faint", off: "bg-faint" }[state] ?? "bg-faint";
              return (
                <li key={s.code} className="py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className={`size-2 shrink-0 rounded-full ${dot}`} aria-hidden />
                      <p className="truncate font-medium">{s.label}</p>
                      <span className="truncate text-xs text-muted">{s.short}</span>
                    </div>
                    <p className="shrink-0 text-sm font-semibold tabular-nums">{(totals.get(s.code) ?? 0).toLocaleString("fr-CH")}</p>
                  </div>
                  <p className="mt-1 pl-[18px] text-xs text-muted">
                    {state === "off"
                      ? "Source désactivée"
                      : state === "idle"
                        ? "Jamais collectée"
                        : state === "running" || state === "queued"
                          ? "Collecte en cours…"
                          : `${formatDateTime(run?.finished_at ?? run?.started_at)} · ${run?.new_count ?? 0} nouveau${(run?.new_count ?? 0) > 1 ? "x" : ""}`}
                  </p>
                  {state === "error" && run?.error && (
                    <p title={run.error} className="mt-1 line-clamp-2 pl-[18px] text-xs text-danger">
                      {run.error}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>
      </section>
    </div>
  );
}

function Stat({ label, hint, value, href, highlight }: { label: string; hint: string; value: number; href: string; highlight?: boolean }) {
  return (
    <Link
      href={href}
      className={`group relative overflow-hidden rounded-2xl border p-5 transition-colors ${
        highlight ? "border-accent/40 bg-accent-soft hover:border-accent" : "border-line bg-surface hover:border-line-strong"
      }`}
    >
      <p className="text-xs font-medium uppercase tracking-wider text-muted">{label}</p>
      <p className={`mt-2 text-4xl font-semibold tracking-tight tabular-nums ${highlight ? "text-accent" : ""}`}>
        {value.toLocaleString("fr-CH")}
      </p>
      <p className="mt-1 text-xs text-muted">{hint}</p>
    </Link>
  );
}

function Panel({
  title,
  action,
  className = "",
  children,
}: {
  title: string;
  action?: { href: string; label: string };
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`min-w-0 rounded-2xl border border-line bg-surface p-5 ${className}`}>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-fg-2">{title}</h2>
        {action && (
          <Link href={action.href} className="text-sm font-medium text-accent hover:underline">
            {action.label}
          </Link>
        )}
      </div>
      {children}
    </div>
  );
}
