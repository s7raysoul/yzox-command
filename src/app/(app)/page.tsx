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

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Tableau de bord</h1>
        <CollectButton />
      </div>

      <section className="grid gap-4 sm:grid-cols-3">
        <Stat label="Nouveaux projets (7 jours)" value={projectsWeek.count ?? 0} href="/projets" />
        <Stat label="Projets en base" value={projectsTotal.count ?? 0} href="/projets" />
        <Stat label="Entreprises actives" value={activeCompanies.length} href="/entreprises" />
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">Entreprises</h2>
            <Link href="/entreprises" className="text-sm font-medium text-amber-700 hover:underline">
              Gérer
            </Link>
          </div>
          <ul className="divide-y divide-slate-100">
            {activeCompanies.map((c) => {
              const count = matchCounts.get(c.id) ?? 0;
              return (
                <li key={c.id} className="flex items-start justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <Link href={`/entreprises/${c.id}`} className="font-medium hover:underline">
                      {c.name}
                    </Link>
                    <p className="mt-1 text-sm text-slate-500">
                      {c.cfc_codes.map((code) => CFC_LABELS[code] ?? `CFC ${code}`).join(" · ") || "Aucun métier défini"}
                    </p>
                  </div>
                  <Link
                    href={`/projets?entreprise=${c.id}`}
                    className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${
                      count > 0 ? "bg-emerald-50 text-emerald-800 hover:bg-emerald-100" : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {count} pertinent{count > 1 ? "s" : ""} · 7 j
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="mb-4 font-semibold">Sources de données</h2>
          <ul className="divide-y divide-slate-100">
            {SOURCES.map((s) => {
              const run = lastRuns.get(s.code);
              return (
                <li key={s.code} className="flex items-start justify-between gap-4 py-3">
                  <div>
                    <p className="font-medium">{s.label}</p>
                    <p className="text-sm text-slate-500">{s.detail}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                    {!s.authorized ? (
                      <Badge tone="amber">{s.ready ? "Prête, autorisation à demander" : "Autorisation à demander"}</Badge>
                    ) : !s.ready ? (
                      <Badge tone="slate">Collecteur en préparation</Badge>
                    ) : !run ? (
                      <Badge tone="slate">Jamais collectée</Badge>
                    ) : run.status === "error" ? (
                      <>
                        <Badge tone="red">Dernière collecte en échec</Badge>
                        {run.error && (
                          <span title={run.error} className="line-clamp-2 max-w-56 text-xs text-red-700">
                            {run.error}
                          </span>
                        )}
                      </>
                    ) : run.status === "running" ? (
                      <Badge tone="slate">Collecte en cours</Badge>
                    ) : (
                      <Badge tone="green">{(totals.get(s.code) ?? 0).toLocaleString("fr-CH")} projets en base</Badge>
                    )}
                    {run && (
                      <span className="text-xs text-slate-500">
                        Dernier passage {formatDateTime(run.finished_at ?? run.started_at)}
                        {run.status === "success" && ` · ${run.new_count ?? 0} nouveau${(run.new_count ?? 0) > 1 ? "x" : ""}`}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <Link href={href} className="rounded-2xl border border-slate-200 bg-white p-5 hover:border-amber-400">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p>
    </Link>
  );
}

function Badge({ tone, children }: { tone: "green" | "amber" | "slate" | "red"; children: React.ReactNode }) {
  const tones = {
    green: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-800",
    slate: "bg-slate-100 text-slate-600",
    red: "bg-red-50 text-red-700",
  };
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}
