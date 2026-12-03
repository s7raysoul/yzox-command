import { ChevronDown, CircleAlert, CircleCheck, CircleDashed, CircleEllipsis, CircleOff, LoaderCircle, Pause, RefreshCw, TriangleAlert, type LucideIcon } from "lucide-react";
import { collectionHealth } from "@/collectors/health";
import { groupSummary, sourceHealth, type HealthState } from "@/collectors/etat-des-sources";
import { formatCount } from "@/estimates/numbers";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { PastilleRonde } from "@/kit/ligne";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { SOURCE_LABELS, SOURCES } from "@/lib/referentiels";
import { BoutonTache } from "@/app/(app)/_outils/bouton-tache";
import { startCollect } from "../jobs-actions";

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

function plural(count: number, one: string, many: string) {
  return count > 1 ? many : one;
}

/** Dernier passage de chaque source, nombre de projets par source et au total. */
async function loadSources(supabase: Supabase) {
  const [projectsTotal, collection, sourceCounts] = await Promise.all([
    supabase.from("projects").select("id", { count: "exact", head: true }),
    collectionHealth(supabase),
    Promise.all(
      SOURCES.map(async (s) => {
        const { count } = await supabase.from("projects").select("id", { count: "exact", head: true }).eq("source", s.code);
        return [s.code, count ?? 0] as const;
      }),
    ),
  ]);
  return { projectsTotal: projectsTotal.count ?? 0, lastRuns: collection.lastRuns, totals: new Map<string, number>(sourceCounts) };
}

// L'icône porte le sens avec la couleur (jamais la couleur seule) : ✓ faite (aussi par un chemin de secours, avec sa phrase), … partielle (la suite au passage suivant), ⚠ pas
// ce matin, ! échec, roue en cours, pause. Les états et leurs mots : src/collectors/etat-des-sources.ts.
const ETATS: Record<HealthState, { icone: LucideIcon; ton: "neutre" | "presse" | "document"; texte: string }> = {
  ok: { icone: CircleCheck, ton: "document", texte: "text-encre" },
  secours: { icone: CircleCheck, ton: "document", texte: "text-encre" },
  partielle: { icone: CircleEllipsis, ton: "document", texte: "text-encre" },
  old: { icone: TriangleAlert, ton: "presse", texte: "text-presse" },
  arrete: { icone: Pause, ton: "neutre", texte: "text-encre-2" },
  error: { icone: CircleAlert, ton: "presse", texte: "text-erreur" },
  running: { icone: LoaderCircle, ton: "document", texte: "text-action-texte" },
  idle: { icone: CircleDashed, ton: "neutre", texte: "text-encre-2" },
  off: { icone: CircleOff, ton: "neutre", texte: "text-encre-2" },
};

type SourceRun = { status: string; finished_at: string | null; started_at: string; new_count: number | null; error: string | null };
type SourceLine = { source: (typeof SOURCES)[number]; run: SourceRun | undefined; total: number };

/**
 * Collecte des chantiers (Réglages, lot 7b) : quand plusieurs sources sont dans le même état, une seule ligne le dit ; seules
 * les sources différentes ont leur propre ligne, et le détail de chaque source reste dans « Voir chaque source ». « Lancer la
 * collecte » est sous la liste. Mêmes lectures qu'avant (collectionHealth, projets par source).
 */
export async function SourcesPanel({ className, arretee = false }: { className?: string; arretee?: boolean }) {
  const { supabase } = await requireUser();
  const today = todayZurich();
  const { projectsTotal, lastRuns, totals } = await loadSources(supabase);
  const lines = SOURCES.map((s) => {
    const line: SourceLine = { source: s, run: lastRuns.get(s.code), total: totals.get(s.code) ?? 0 };
    return { ...line, health: sourceHealth(line.source, line.run, today, arretee) };
  });
  const groups = new Map<HealthState, typeof lines>();
  for (const line of lines) groups.set(line.health.state, [...(groups.get(line.health.state) ?? []), line]);
  const [mainState, main] = [...groups].sort(([, a], [, b]) => b.length - a.length)[0] ?? [];
  const grouped = main && main.length > 1 ? main : [];
  const others = lines.filter((line) => !grouped.includes(line));
  const latest = grouped
    .map((line) => line.health.at)
    .filter((at): at is string => Boolean(at))
    .sort()
    .at(-1);

  return (
    <Carte id="collecte" titre="Collecte des chantiers" compteur={`${formatCount(projectsTotal)} au total`} className={cn("scroll-mt-6", className)}>
      <p className="px-[18px] pb-1 text-second text-encre-2">
        {arretee ? "La collecte automatique du matin est arrêtée." : "Les sources sont lues chaque matin."}
      </p>
      {mainState && grouped.length > 0 && (
        <div className="flex min-h-[68px] items-center gap-3.5 px-[18px] py-2.5">
          <PastilleRonde ton={ETATS[mainState].ton}><IconeEtat etat={mainState} /></PastilleRonde>
          <p className={cn("min-w-0 text-courant font-semibold", ETATS[mainState].texte)}>{groupSummary(mainState, grouped.length, lines.length, latest, today)}</p>
        </div>
      )}
      {others.map((line) => (
        <SourceRow key={line.source.code} line={line} />
      ))}
      {grouped.length > 0 && (
        <details className="group/sources">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-1.5 px-[18px] text-courant font-bold text-action-texte hover:underline [&::-webkit-details-marker]:hidden">
            Voir chaque source
            <ChevronDown aria-hidden className="size-5 stroke-2 transition-transform group-open/sources:rotate-180 motion-reduce:transition-none" />
          </summary>
          {lines.map((line) => (
            <SourceRow key={line.source.code} line={line} />
          ))}
        </details>
      )}
      <div className="border-t border-filet px-[18px] pt-3 pb-2">
        <BoutonTache
          start={startCollect}
          label="Lancer la collecte"
          enCoursLabel="Collecte en cours…"
          aide="Collecte puis tri par l'IA, en arrière-plan : quelques minutes."
          icone={<RefreshCw aria-hidden />}
        />
      </div>
    </Carte>
  );
}

function IconeEtat({ etat }: { etat: HealthState }) {
  const Icone = ETATS[etat].icone;
  return <Icone />;
}

function SourceRow({ line }: { line: SourceLine & { health: ReturnType<typeof sourceHealth> } }) {
  const { source: s, run, health } = line;
  const total = formatCount(line.total);
  const fresh = run?.new_count ?? 0;
  const nouveaux = run && health.state !== "off" && health.state !== "running" ? (fresh > 0 ? `${fresh} ${plural(fresh, "nouveau", "nouveaux")}` : "aucun nouveau") : null;
  return (
    <div className="flex min-h-[68px] items-center gap-3.5 px-[18px] py-2.5">
      <PastilleRonde ton={ETATS[health.state].ton}>
        <IconeEtat etat={health.state} />
      </PastilleRonde>
      <div className="min-w-0 flex-1">
        <p className="text-courant leading-[1.3] font-semibold [overflow-wrap:anywhere]">{SOURCE_LABELS[s.code]}</p>
        <p className="mt-0.5 text-second text-encre-2">
          <span className={cn("font-semibold", ETATS[health.state].texte)}>{health.label}</span>
          {health.when && `, ${health.when}`}
          {nouveaux && `, ${nouveaux}`}
        </p>
        {health.state === "error" && run?.error && (
          <p title={run.error} className="mt-0.5 line-clamp-2 text-second text-erreur">
            {run.error}
          </p>
        )}
        {/* Passage partiel (ce qui manque et quand ce sera repris) ou lu par un chemin de secours (pourquoi) : en gris, ni succès sans
            nuance, ni échec. */}
        {(health.state === "partielle" || health.state === "secours") && health.detail && (
          <p title={health.detail} className="mt-0.5 line-clamp-2 text-second text-encre-2">
            {health.detail}
          </p>
        )}
      </div>
      <p className="shrink-0 text-right text-courant font-bold">
        {total}
        <span className="mt-0.5 block text-second font-semibold text-encre-2">au total</span>
      </p>
    </div>
  );
}
