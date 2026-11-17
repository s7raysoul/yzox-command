import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { REDACTION_RECENTE_MS } from "@/triage/lettres";
import { refusDeRefaire } from "./refaire";

// « Refaire avec l'IA » (lot 8, point 4), sans Next : l'action serveur (_lettres/refaire-actions.ts) l'appelle, les tests lui
// passent un faux client et un faux lancement (aucune tâche, aucun appel à l'IA).

type Client = SupabaseClient<Database>;

/**
 * Lance la rédaction « refaire » si la lettre ou l'offre est encore ouverte (refusDeRefaire : ni partie, ni déposée, ni mise de
 * côté, ni au courrier à poster) et si aucune rédaction n'est déjà en cours pour elle. La tâche revérifie tout au moment
 * d'écrire, et ne laisse passer qu'une rédaction à la fois (uneAutreRedaction, src/jobs/run.ts).
 */
export async function refaireSur(
  supabase: Client,
  { projectId, companyId, lancer }: { projectId: string; companyId: string; lancer: (payload: { projectId: string; companyId: string; refaire: true }) => Promise<string> },
): Promise<{ jobId?: string; error?: string }> {
  const depuis = new Date(Date.now() - REDACTION_RECENTE_MS).toISOString();
  const [{ data: d }, { data: taches }] = await Promise.all([
    supabase.from("offer_drafts").select("kind, status, sent_at, send_error, depose_le, channel").eq("project_id", projectId).eq("company_id", companyId).maybeSingle(),
    supabase.from("jobs").select("id").eq("type", "draft").in("status", ["queued", "running"]).eq("payload->>projectId", projectId).eq("payload->>companyId", companyId).gte("created_at", depuis).limit(1),
  ]);
  const non = refusDeRefaire(d ?? null, (taches ?? []).length > 0);
  if (non) return { error: non };
  try {
    return { jobId: await lancer({ projectId, companyId, refaire: true }) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
