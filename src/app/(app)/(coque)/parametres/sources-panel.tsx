import { ChevronRight, TriangleAlert } from "lucide-react";
import { STALE_MS, collectionHealth } from "@/collectors/health";
import { cn } from "@/components/ui/cn";
import { Panel, listClass } from "@/components/ui/panel";
import { formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import { relativeDateTime, todayZurich, zurichNowTime } from "@/lib/format";
import { SOURCE_LABELS, SOURCES } from "@/lib/referentiels";
import { CollectButton } from "../collect-button";

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

// Heure suisse après laquelle la collecte du matin (5 h UTC) devrait être faite.
const MORNING_DEADLINE = "08:00";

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

// « arrete » : pas de collecte ce matin parce que la collecte automatique est arrêtée (attendu : ton neutre, sans triangle).
type HealthState = "ok" | "old" | "arrete" | "error" | "running" | "idle" | "off";

// Texte de l'état ; son glyphe est dans HealthGlyph.
const HEALTH: Record<HealthState, { text: string }> = {
  ok: { text: "text-fg-2" },
  old: { text: "text-fg-2" },
  arrete: { text: "text-muted" },
  error: { text: "text-danger" },
  running: { text: "text-accent" },
  idle: { text: "text-muted" },
  off: { text: "text-muted" },
};

/**
 * Glyphe de l'état, dans une case de 12 px : point (collectée, en cours, rien), triangle « à vérifier » (pas de collecte ce
 * matin) ou carré barré de rouge de l'erreur. La forme porte le sens, pas la couleur seule.
 */
function HealthGlyph({ state, className }: { state: HealthState; className?: string }) {
  return (
    <span className={cn("flex size-3 shrink-0 items-center justify-center", className)} aria-hidden>
      {state === "old" ? (
        <TriangleAlert className="size-3 text-accent" />
      ) : state === "error" ? (
        <span className="size-2.5 rounded-[2px] barrage" />
      ) : (
        <span className={cn("size-2 rounded-full", state === "ok" ? "bg-success" : state === "running" ? "bg-accent" : "bg-faint")} />
      )}
    </span>
  );
}

/**
 * État d'une source, en mots. La collecte tourne vers 6–7 h : après 8 h, une dernière collecte d'un jour précédent
 * est signalée « à vérifier » (« Pas de collecte ce matin », triangle) ; collecte automatique arrêtée : le même texte, en
 * neutre (point gris), puisque c'est attendu.
 */
function sourceHealth(
  source: (typeof SOURCES)[number],
  run: { status: string; finished_at: string | null; started_at: string } | undefined,
  today: string,
  arretee = false,
): { state: HealthState; label: string; when?: string; at?: string } {
  if (!source.authorized || !source.ready) return { state: "off", label: "Source désactivée" };
  if (!run) return { state: "idle", label: "Jamais collectée" };
  if (run.status === "running" || run.status === "queued") return { state: "running", label: "Collecte en cours…" };
  const at = run.finished_at ?? run.started_at;
  const when = relativeDateTime(at, today);
  if (run.status === "error") return { state: "error", label: "Échec de la collecte", when, at };
  const age = Date.now() - Date.parse(at);
  const missedThisMorning = todayZurich(new Date(at)) < today && zurichNowTime() >= MORNING_DEADLINE;
  if (age > STALE_MS || missedThisMorning) return { state: arretee ? "arrete" : "old", label: "Pas de collecte ce matin", when: `dernière ${when}`, at };
  return { state: "ok", label: `Collecté ${when}`, at };
}

type SourceRun = { status: string; finished_at: string | null; started_at: string; new_count: number | null; error: string | null };
type SourceLine = { source: (typeof SOURCES)[number]; run: SourceRun | undefined; total: number };

/** Résumé d'un groupe de sources dans le même état (« Pas de collecte ce matin pour les 5 sources, dernière … »). */
function groupSummary(state: HealthState, count: number, of: number, latest: string | undefined, today: string) {
  const scope = count === of ? `les ${count} sources` : `${count} sources sur ${of}`;
  const when = latest ? relativeDateTime(latest, today) : null;
  switch (state) {
    case "ok":
      return `Collecte faite pour ${scope}${when ? `, la dernière ${when}` : ""}.`;
    case "old":
      return `Pas de collecte ce matin pour ${scope}${when ? `, dernière ${when}` : ""}.`;
    case "arrete":
      return `Pas de collecte ce matin pour ${scope} : la collecte automatique est arrêtée${when ? ` (dernière ${when})` : ""}.`;
    case "error":
      return `Échec de la collecte pour ${scope}${when ? `, ${when}` : ""}.`;
    case "running":
      return `Collecte en cours pour ${scope}…`;
    case "idle":
      return `Jamais collectées : ${scope}.`;
    case "off":
      return `Désactivées : ${scope}.`;
  }
}

/**
 * Collecte (ancien panneau « Sources » de l'accueil) : quand plusieurs sources sont dans le même état, une seule ligne le
 * dit ; seules les sources différentes ont leur propre ligne. Le détail de chaque source reste dans « Voir le détail par
 * source ». « Lancer la collecte » est dans l'en-tête du panneau.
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
    <Panel
      id="collecte"
      title="Collecte"
      description={`${formatCount(projectsTotal)} projets au total, ${arretee ? "collecte automatique du matin arrêtée" : "collectés chaque matin"}.`}
      flush
      className={className}
      action={<CollectButton size="sm" />}
    >
      <ul className={listClass}>
        {mainState && grouped.length > 0 && (
          <li className="flex min-w-0 items-center gap-2 px-5 py-3 lg:px-6">
            <HealthGlyph state={mainState} />
            <span className={cn("font-medium", mainState === "ok" ? "text-fg" : HEALTH[mainState].text)}>
              {groupSummary(mainState, grouped.length, lines.length, latest, today)}
            </span>
          </li>
        )}
        {others.map((line) => (
          <SourceRow key={line.source.code} line={line} />
        ))}
      </ul>
      {grouped.length > 0 && (
        <details className="group border-t border-line px-5 lg:px-6">
          <summary className="flex h-11 cursor-pointer list-none items-center gap-1.5 text-small font-medium text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-4 text-muted transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
            Voir le détail par source
          </summary>
          <ul className={cn(listClass, "-mx-5 border-t border-line lg:-mx-6")}>
            {lines.map((line) => (
              <SourceRow key={line.source.code} line={line} />
            ))}
          </ul>
        </details>
      )}
    </Panel>
  );
}

function SourceRow({ line }: { line: SourceLine & { health: ReturnType<typeof sourceHealth> } }) {
  const { source: s, run, health } = line;
  const total = formatCount(line.total);
  const fresh = run?.new_count ?? 0;
  const counts =
    run && health.state !== "off" && health.state !== "running"
      ? `${fresh > 0 ? `${fresh} ${plural(fresh, "nouveau", "nouveaux")}` : "Aucun nouveau"}, ${total} au total`
      : `${total} au total`;
  return (
    <li className="min-w-0 px-5 py-3 lg:px-6">
      {/* Téléphone : chiffres sur leur propre ligne, pour ne pas couper le nom de la source. */}
      <div className="flex min-w-0 items-baseline justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2">
          <HealthGlyph state={health.state} className="self-center" />
          <span className="truncate font-medium text-fg">{SOURCE_LABELS[s.code]}</span>
        </p>
        <p className="shrink-0 text-small text-muted tabular-nums max-sm:hidden">{counts}</p>
      </div>
      <p className="pl-5 text-small text-muted">
        <span className={HEALTH[health.state].text}>{health.label}</span>
        {health.when && `, ${health.when}`}
      </p>
      <p className="pl-5 text-small text-muted tabular-nums sm:hidden">{counts}</p>
      {health.state === "error" && run?.error && (
        <p title={run.error} className="line-clamp-2 pl-5 text-small text-danger">
          {run.error}
        </p>
      )}
    </li>
  );
}
