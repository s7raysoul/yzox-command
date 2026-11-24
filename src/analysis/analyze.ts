import Anthropic from "@anthropic-ai/sdk";
import type { Tables } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { CFC_CODES, OUTPUT_SCHEMA, SYSTEM_PROMPT, describeProject, mergeDuplicateTrades, type Analysis } from "./prompt";

// Modèle par défaut : Claude Opus 5.5. ANALYSIS_MODEL permet d'en choisir un autre (ex. claude-haiku-5-5).
export const MODEL = process.env.ANALYSIS_MODEL || "claude-opus-5-5";
const CONCURRENCY = 5;
const BATCH = 500;

// Prix publics par million de tokens (entrée, sortie), pour estimer le coût d'un passage.
export const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

type Project = Tables<"projects">;

export type AnalysisSummary = {
  analyzed: number;
  failed: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number | null;
  /**
   * Le tri s'est arrêté à l'heure (src/jobs/budget-collecte.ts) avant d'avoir tout trié : restants, les avis lus pour ce passage
   * et pas encore triés (au moins), repris au tri suivant (projects_to_analyze : tout avis sans analyse).
   */
  arrete?: "temps";
  restants?: number;
};

/** Un appel à l'IA pour un projet ; n'écrit rien. Une réponse refusée ou incomplète revient avec error ; une panne lève. */
export async function analyzeOne(client: Anthropic, project: Project, { signal }: { signal?: AbortSignal } = {}) {
  // Repli côté serveur en cas de refus (non disponible pour Haiku).
  const fallback = MODEL.startsWith("claude-haiku")
    ? {}
    : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };

  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: describeProject(project) }],
    output_config: { effort: "low", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
    ...fallback,
  }, signal ? { signal } : undefined);

  // input_tokens n'inclut pas la part du prompt écrite ou lue en cache : on les compte à part pour le coût.
  const usage = {
    input: response.usage.input_tokens,
    cacheWrite: response.usage.cache_creation_input_tokens ?? 0,
    cacheRead: response.usage.cache_read_input_tokens ?? 0,
    output: response.usage.output_tokens,
  };
  if (response.stop_reason === "refusal") {
    return { error: "Analyse refusée par le modèle", usage, model: response.model };
  }
  const text = response.content.find((b) => b.type === "text");
  if (!text || text.type !== "text" || response.stop_reason === "max_tokens") {
    return { error: `Réponse incomplète (${response.stop_reason})`, usage, model: response.model };
  }
  const analysis = JSON.parse(text.text) as Analysis;
  analysis.trades = mergeDuplicateTrades(analysis.trades.filter((t) => CFC_CODES.includes(t.cfc)));
  return { analysis, usage, model: response.model };
}

/** Analyse les projets qui n'ont encore jamais été analysés, du plus récent au plus ancien. */
// sources : limite l'analyse à certaines sources (une tâche de collecte par source analyse seulement ses projets).
// debutMax : après cet instant (millisecondes), aucun nouvel avis n'est envoyé à l'IA ; fin : un appel encore en cours est
// interrompu (rien n'est enregistré pour lui, il est repris au tri suivant). Sans eux (pnpm analyze), aucune limite.
type Options = { limit?: number; log?: (message: string) => void; sources?: string[]; debutMax?: number; fin?: number };

export async function analyzePending({ limit = 200, log = () => {}, sources, debutMax, fin }: Options = {}): Promise<AnalysisSummary> {
  const supabase = createAdminClient();
  const client = new Anthropic({ maxRetries: 4 });
  // Une seule minuterie pour tous les appels : à `fin`, ceux qui tournent encore s'arrêtent.
  const signal = fin === undefined ? undefined : AbortSignal.timeout(Math.max(0, fin - Date.now()));
  const plusLeTemps = () => debutMax !== undefined && Date.now() >= debutMax;
  let arrete = false;
  let enregistresDuLot = 0;

  const summary: AnalysisSummary = { analyzed: 0, failed: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: null };
  // Équivalent en tokens d'entrée plein tarif : écriture en cache ×1,25, lecture ×0,1.
  let billedInput = 0;
  let projects: Project[] = [];
  let next = 0;

  async function worker() {
    while (next < projects.length) {
      if (plusLeTemps() || signal?.aborted) {
        arrete = true;
        return;
      }
      const project = projects[next++];
      try {
        const result = await analyzeOne(client, project, { signal });
        const { input, cacheWrite, cacheRead, output } = result.usage;
        summary.inputTokens += input + cacheWrite + cacheRead;
        summary.outputTokens += output;
        billedInput += input + cacheWrite * 1.25 + cacheRead * 0.1;
        const row = result.analysis
          ? { ...result.analysis, trades: result.analysis.trades, error: null }
          : { error: result.error };
        const { error: saveError } = await supabase.from("project_analyses").upsert({
          project_id: project.id,
          model: result.model,
          input_tokens: result.usage.input + result.usage.cacheWrite + result.usage.cacheRead,
          output_tokens: result.usage.output,
          ...row,
        });
        if (saveError) throw new Error(saveError.message);
        enregistresDuLot++;
        if (result.analysis) summary.analyzed++;
        else summary.failed++;
      } catch (e) {
        // Erreur réseau ou API, ou appel interrompu à l'heure : rien n'est enregistré, le projet sera repris au prochain passage.
        if (signal?.aborted) arrete = true;
        summary.failed++;
        log(`échec pour ${project.source}/${project.source_ref} : ${e instanceof Error ? e.message : e}`);
      }
      if ((summary.analyzed + summary.failed) % 25 === 0) {
        log(`${summary.analyzed + summary.failed} traités`);
      }
    }
  }

  // Par lots : la base ne renvoie pas plus de 1000 lignes par requête.
  let remaining = limit;
  while (remaining > 0) {
    let query = supabase
      .from("projects_to_analyze")
      .select("*")
      .order("published_on", { ascending: false, nullsFirst: false })
      .limit(Math.min(remaining, BATCH));
    if (sources) query = query.in("source", sources);
    const { data: pending, error } = await query;
    if (error) throw new Error(error.message);
    projects = (pending ?? []) as Project[];
    if (projects.length === 0) break;

    log(`${projects.length} projets à analyser avec ${MODEL}`);
    const before = summary.analyzed + summary.failed;
    const savedBefore = summary.analyzed;
    next = 0;
    enregistresDuLot = 0;
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (arrete) {
      // Les avis de ce lot sans analyse enregistrée : pas encore envoyés, ou interrompus. Repris au tri suivant.
      summary.arrete = "temps";
      summary.restants = projects.length - enregistresDuLot;
      log(`temps du tri écoulé : ${summary.restants} projets repris au prochain passage`);
      break;
    }
    remaining -= summary.analyzed + summary.failed - before;
    // Si rien n'a pu être enregistré (API indisponible…), on s'arrête plutôt que de reprendre les mêmes projets.
    if (summary.analyzed === savedBefore) break;
  }

  const price = PRICES[MODEL];
  if (price) {
    summary.estimatedCostUsd = (billedInput * price[0] + summary.outputTokens * price[1]) / 1_000_000;
  }
  return summary;
}
