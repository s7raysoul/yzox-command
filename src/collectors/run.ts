import { linkProjectArchitects } from "@/architects/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { communeFromLv95 } from "./geo";
import { COLLECTORS } from "./index";
import { fixCp1252, sleep } from "./http";
import type { ProjectRecord, SourceCode } from "./types";

const FIRST_RUN_DAYS = 30;
const OVERLAP_DAYS = 2;
const CHUNK = 200;

export type RunSummary = {
  source: SourceCode;
  status: "success" | "error";
  fetched: number;
  created: number;
  error?: string;
  sample?: ProjectRecord[];
};

type Options = { dryRun?: boolean; log?: (message: string) => void };

export async function runCollectors(sources: SourceCode[], { dryRun = false, log = () => {} }: Options = {}) {
  const supabase = createAdminClient();
  const summaries: RunSummary[] = [];

  for (const source of sources) {
    const collector = COLLECTORS[source];
    if (!collector) {
      summaries.push({ source, status: "error", fetched: 0, created: 0, error: "Collecteur non disponible" });
      continue;
    }
    const prefix = (message: string) => log(`[${source}] ${message}`);

    // Reprend là où le dernier passage réussi s'était arrêté, avec une marge de sécurité.
    const { data: lastRun } = await supabase
      .from("collector_runs")
      .select("started_at")
      .eq("source", source)
      .eq("status", "success")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const since = lastRun
      ? new Date(new Date(lastRun.started_at).getTime() - OVERLAP_DAYS * 86_400_000)
      : new Date(Date.now() - FIRST_RUN_DAYS * 86_400_000);

    let runId: string | null = null;
    if (!dryRun) {
      const { data } = await supabase.from("collector_runs").insert({ source }).select("id").single();
      runId = data?.id ?? null;
    }

    try {
      const records = dedupe(await collector.collect({ since, log: prefix }));

      if (dryRun) {
        summaries.push({ source, status: "success", fetched: records.length, created: 0, sample: records.slice(0, 3) });
        continue;
      }

      const existing = await existingRows(supabase, source, records);
      keepKnownValues(records, existing);
      await collector.enrich?.(records, { since, log: prefix });
      await fillCommunes(records, prefix);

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
        .update({ status: "success", finished_at: new Date().toISOString(), fetched_count: records.length, new_count: created })
        .eq("id", runId!);
      summaries.push({ source, status: "success", fetched: records.length, created });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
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

/** Vaud et Genève ne donnent pas la commune : on la déduit des coordonnées, une seule fois par projet. */
async function fillCommunes(records: ProjectRecord[], log: (m: string) => void) {
  let lookups = 0;
  for (const record of records) {
    if (record.commune) continue;
    if (record.lv95_east == null || record.lv95_north == null) continue;
    try {
      record.commune = await communeFromLv95(record.lv95_east, record.lv95_north);
      lookups++;
      await sleep(100);
    } catch {
      // Commune facultative : on réessaiera au prochain passage.
    }
  }
  if (lookups > 0) log(`${lookups} communes retrouvées par géolocalisation`);
}
