import { linkProjectArchitects } from "@/architects/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { communeFromLv95 } from "./geo";
import { CHEMIN_DE_SECOURS, PASSAGE_PARTIEL } from "./health";
import { COLLECTORS } from "./index";
import { TempsEcoule, fixCp1252, sleep, sousEcheance } from "./http";
import type { ProjectRecord, SourceCode } from "./types";

const FIRST_RUN_DAYS = 30;
const OVERLAP_DAYS = 2;
const CHUNK = 200;

/**
 * Une collecte enregistrée mais pas complète : le temps donné aux lectures chez la source est passé (TempsEcoule) pendant les
 * compléments (avis PDF, communes), ou le service des communes ne répondait plus. Tous les avis lus sont enregistrés ; ce qui
 * manque (communes, avis PDF) est repris au passage suivant, qui relit ces avis. raison : « temps », les compléments (avis PDF)
 * ont été coupés ; « communes », seules des communes manquent. detail : la phrase gardée dans le passage
 * (collector_runs.error) et dans le résultat de la tâche.
 */
export type CollectePartielle = { raison: "temps" | "communes"; communes: number; detail: string };

export type RunSummary = {
  source: SourceCode;
  status: "success" | "error";
  fetched: number;
  created: number;
  error?: string;
  partielle?: CollectePartielle;
  /** Lue par un chemin de secours (l'adresse habituelle de la source est en panne) : la phrase gardée avec le passage. */
  secours?: string;
  sample?: ProjectRecord[];
};

/**
 * fin : l'instant (en millisecondes) après lequel plus aucune requête ne part chez les sources (src/jobs/budget-collecte.ts) ;
 * sans fin (pnpm collect), aucune limite.
 */
type Options = { dryRun?: boolean; log?: (message: string) => void; fin?: number };

/** Ce que dit une source dont la lecture n'a pas fini à temps : rien n'est enregistré, tout est relu au passage suivant. */
export const LECTURE_HORS_DELAI =
  "La source n'a pas fini de répondre dans le temps de la collecte : rien n'a été enregistré, tout sera relu à la prochaine collecte.";

/** Le début de la phrase gardée dans un passage partiel ou lu par un secours (collector_runs.error d'un passage « success ») : src/collectors/health.ts. */
export { CHEMIN_DE_SECOURS, PASSAGE_PARTIEL };

type PassageLu = { started_at: string; error: string | null };

/**
 * Le dernier passage réussi et complet, d'où repart la collecte suivante (les passages sont donnés du plus récent au plus
 * ancien) : sans phrase, ou lu par un chemin de secours (complet lui aussi). Un passage partiel est sauté : ses avis seront relus.
 */
export function dernierPassageComplet<T extends PassageLu>(passages: readonly T[]): T | null {
  return passages.find((p) => p.error === null || p.error.startsWith(CHEMIN_DE_SECOURS)) ?? null;
}

/** La phrase gardée avec un passage réussi : la collecte partielle d'abord (elle retient le point de départ), sinon le secours. */
export function phraseDuPassage(partielle: CollectePartielle | null, secours: string | null): string | null {
  if (partielle) return partielle.detail;
  return secours ? `${CHEMIN_DE_SECOURS} : ${secours}` : null;
}

export async function runCollectors(sources: SourceCode[], { dryRun = false, log = () => {}, fin }: Options = {}) {
  const lire = <T>(fn: () => Promise<T>) => (fin === undefined ? fn() : sousEcheance(fin, fn));
  const supabase = createAdminClient();
  const summaries: RunSummary[] = [];

  for (const source of sources) {
    const collector = COLLECTORS[source];
    if (!collector) {
      summaries.push({ source, status: "error", fetched: 0, created: 0, error: "Collecteur non disponible" });
      continue;
    }
    const prefix = (message: string) => log(`[${source}] ${message}`);

    // Reprend là où le dernier passage réussi et complet s'était arrêté, avec une marge de sécurité : un passage partiel (sa
    // phrase dans error) n'avance pas le point de départ, pour que ses avis soient relus et complétés au passage suivant.
    // Un passage lu par un chemin de secours est complet, lui aussi (dernierPassageComplet).
    const { data: passages } = await supabase
      .from("collector_runs")
      .select("started_at, error")
      .eq("source", source)
      .eq("status", "success")
      .order("started_at", { ascending: false })
      .limit(60);
    const lastRun = dernierPassageComplet(passages ?? []);
    const since = lastRun
      ? new Date(new Date(lastRun.started_at).getTime() - OVERLAP_DAYS * 86_400_000)
      : new Date(Date.now() - FIRST_RUN_DAYS * 86_400_000);

    let runId: string | null = null;
    if (!dryRun) {
      const { data } = await supabase.from("collector_runs").insert({ source }).select("id").single();
      runId = data?.id ?? null;
    }

    try {
      let secours: string | null = null;
      const records = dedupe(await lire(() => collector.collect({ since, log: prefix, secours: (phrase) => (secours = phrase) })));
      const lueParSecours = secours as string | null;

      if (dryRun) {
        summaries.push({ source, status: "success", fetched: records.length, created: 0, sample: records.slice(0, 3), ...(lueParSecours ? { secours: lueParSecours } : {}) });
        continue;
      }

      const existing = await existingRows(supabase, source, records);
      keepKnownValues(records, existing);
      // Les compléments (avis PDF, communes) s'arrêtent à l'échéance : les avis lus sont enregistrés quand même.
      let tempsEcoule = false;
      try {
        await lire(async () => collector.enrich?.(records, { since, log: prefix }));
      } catch (e) {
        if (!(e instanceof TempsEcoule)) throw e;
        tempsEcoule = true;
      }
      const communes = await lire(() => fillCommunes(records, prefix));
      const partielle = collectePartielle(tempsEcoule, communes);
      if (partielle) prefix(partielle.detail);
      const phrase = phraseDuPassage(partielle, lueParSecours);

      for (let i = 0; i < records.length; i += CHUNK) {
        const { error } = await supabase
          .from("projects")
          .upsert(records.slice(i, i + CHUNK), { onConflict: "source,source_ref" });
        if (error) throw new Error(error.message);
      }

      const created = records.filter((r) => !existing.has(r.source_ref)).length;
      prefix(`${records.length} projets enregistrés, dont ${created} nouveaux`);
      await supabase
        .from("collector_runs")
        .update({
          status: "success",
          finished_at: new Date().toISOString(),
          fetched_count: records.length,
          new_count: created,
          ...(phrase ? { error: phrase } : {}),
        })
        .eq("id", runId!);
      summaries.push({ source, status: "success", fetched: records.length, created, ...(partielle ? { partielle } : {}), ...(lueParSecours ? { secours: lueParSecours } : {}) });
    } catch (e) {
      const message = e instanceof TempsEcoule ? LECTURE_HORS_DELAI : e instanceof Error ? e.message : String(e);
      prefix(`échec : ${message}`);
      if (runId) {
        await supabase
          .from("collector_runs")
          .update({ status: "error", finished_at: new Date().toISOString(), error: message })
          .eq("id", runId);
      }
      summaries.push({ source, status: "error", fetched: 0, created: 0, error: message });
    }
  }

  // Fiches architectes des projets enregistrés (FR, NE) : la collecte n'échoue jamais à cause de ce lien.
  if (!dryRun) {
    try {
      const { linked, created } = await linkProjectArchitects(supabase);
      if (linked > 0) log(`${linked} projets reliés à leur architecte (${created} nouvelles fiches)`);
    } catch (e) {
      log(`lien des architectes impossible : ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return summaries;
}

function dedupe(records: ProjectRecord[]) {
  return [...new Map(records.map((r) => [r.source_ref, cleanStrings(r)])).values()];
}

function cleanStrings(record: ProjectRecord): ProjectRecord {
  const cleaned: Record<string, unknown> = { ...record };
  for (const [key, value] of Object.entries(cleaned)) {
    if (typeof value === "string") cleaned[key] = fixCp1252(value);
  }
  return cleaned as ProjectRecord;
}

// Valeurs obtenues lors d'un passage précédent (géolocalisation, lecture de PDF…) qu'un nouveau passage ne doit pas effacer.
const KEPT_FIELDS = ["commune", "address", "parcel", "applicant", "owner", "architect", "architect_contact"] as const;
type KnownValues = Pick<ProjectRecord, (typeof KEPT_FIELDS)[number]>;

/** Projets déjà en base pour cette source, avec les valeurs à conserver. */
async function existingRows(supabase: ReturnType<typeof createAdminClient>, source: SourceCode, records: ProjectRecord[]) {
  const existing = new Map<string, KnownValues>();
  const refs = records.map((r) => r.source_ref);
  for (let i = 0; i < refs.length; i += CHUNK) {
    const { data, error } = await supabase
      .from("projects")
      .select(`source_ref, ${KEPT_FIELDS.join(", ")}`)
      .eq("source", source)
      .in("source_ref", refs.slice(i, i + CHUNK))
      .returns<(KnownValues & { source_ref: string })[]>();
    if (error) throw new Error(error.message);
    for (const row of data) existing.set(row.source_ref, row);
  }
  return existing;
}

/** Reprend les valeurs connues quand la source ne les fournit pas (une chaîne vide compte : « déjà lu, rien trouvé »). */
function keepKnownValues(records: ProjectRecord[], existing: Map<string, KnownValues>) {
  for (const record of records) {
    const known = existing.get(record.source_ref);
    if (!known) continue;
    for (const field of KEPT_FIELDS) {
      if (record[field] == null && known[field] != null) record[field] = known[field];
    }
  }
}

/**
 * Au-delà de ce nombre d'échecs de suite, le service des communes (geo.admin.ch) est tenu pour indisponible ce matin-là : on
 * cesse de l'interroger (chaque échec peut coûter jusqu'à trois tentatives de 30 secondes), les communes attendent le passage
 * suivant.
 */
export const ECHECS_COMMUNES_MAX = 3;

export type CommunesRetrouvees = { trouvees: number; manquantes: number; arret: "temps" | "service" | null };

/**
 * Vaud et Genève ne donnent pas la commune : on la déduit des coordonnées, une seule fois par projet. Une commune pas trouvée
 * (échec, échéance) reste vide et sera cherchée au passage suivant (keepKnownValues ne garde que les valeurs connues). `chercher`
 * et `pause` : remplacés seulement par les tests.
 */
export async function fillCommunes(
  records: ProjectRecord[],
  log: (m: string) => void,
  { chercher = communeFromLv95, pause = () => sleep(100) }: { chercher?: typeof communeFromLv95; pause?: () => Promise<unknown> } = {},
): Promise<CommunesRetrouvees> {
  let trouvees = 0;
  let echecsDeSuite = 0;
  let arret: CommunesRetrouvees["arret"] = null;
  for (const record of records) {
    if (record.commune) continue;
    if (record.lv95_east == null || record.lv95_north == null) continue;
    try {
      record.commune = await chercher(record.lv95_east, record.lv95_north);
      trouvees++;
      echecsDeSuite = 0;
      await pause();
    } catch (e) {
      // Commune facultative : on réessaiera au prochain passage.
      if (e instanceof TempsEcoule) {
        arret = "temps";
        break;
      }
      if (++echecsDeSuite >= ECHECS_COMMUNES_MAX) {
        arret = "service";
        break;
      }
    }
  }
  const manquantes = records.filter((r) => !r.commune && r.lv95_east != null && r.lv95_north != null).length;
  if (trouvees > 0) log(`${trouvees} communes retrouvées par géolocalisation`);
  if (arret === "service") log(`service des communes indisponible : ${manquantes} communes à retrouver au prochain passage`);
  return { trouvees, manquantes, arret };
}

const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

/**
 * La collecte est-elle partielle, et que dit-on ? null : complète. complementsCoupes : les compléments de la source (avis PDF)
 * ont été coupés par l'échéance (raison « temps »). Sinon, seules des communes manquent (raison « communes ») : le service des
 * communes ne répondait plus, ou l'échéance est passée pendant leur recherche ; tous les avis sont lus et enregistrés.
 */
export function collectePartielle(complementsCoupes: boolean, communes: CommunesRetrouvees): CollectePartielle | null {
  const reste = communes.manquantes > 0 ? ` (${pluriel(communes.manquantes, "commune à retrouver", "communes à retrouver")})` : "";
  if (complementsCoupes) {
    return {
      raison: "temps",
      communes: communes.manquantes,
      detail: `${PASSAGE_PARTIEL} : le temps de la collecte est passé avant la fin de la lecture des avis PDF${reste} ; la suite sera reprise à la prochaine collecte.`,
    };
  }
  if (communes.arret === "service" && communes.manquantes > 0) {
    return {
      raison: "communes",
      communes: communes.manquantes,
      detail: `${PASSAGE_PARTIEL} : le service des communes ne répondait plus${reste} ; la suite sera reprise à la prochaine collecte.`,
    };
  }
  if (communes.arret === "temps" && communes.manquantes > 0) {
    return {
      raison: "communes",
      communes: communes.manquantes,
      detail: `${PASSAGE_PARTIEL} : le temps de la collecte est passé pendant la recherche des communes${reste} ; la suite sera reprise à la prochaine collecte.`,
    };
  }
  return null;
}
