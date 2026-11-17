"use server";

import { REDACTION_RECENTE_MS } from "@/triage/lettres";
import { requireUser } from "@/lib/auth";
import { refusHorsEquipe } from "@/lib/equipe";
import { UUID_RE } from "@/lib/validation";
import { startJob } from "@/jobs/run";
import { refusDeRefaire } from "@/offers/refaire";

// « Refaire avec l'IA » (lot 8, point 4), depuis le menu ⋯ de la lettre ou de l'offre : la même rédaction que « Préparer avec
// l'IA » (tâche « draft »), marquée « refaire » pour que la tâche ne remplace jamais une lettre partie ni une offre déposée. Refusée
// avant de lancer quoi que ce soit (refusDeRefaire) ; jamais deux fois d'affilée. Le destinataire corrigé à la main est gardé par
// la rédaction elle-même (createDraft, destinataire_corrige_le).

export async function refaireAvecLIA(projectId: string, companyId: string): Promise<{ jobId?: string; error?: string }> {
  if (typeof projectId !== "string" || typeof companyId !== "string" || !UUID_RE.test(projectId) || !UUID_RE.test(companyId)) return { error: "Lettre introuvable." };
  const { supabase, user } = await requireUser();
  const refus = await refusHorsEquipe(supabase, user.id);
  if (refus) return { error: refus };
  if (!process.env.ANTHROPIC_API_KEY) return { error: "Clé API Anthropic manquante." };
  const depuis = new Date(Date.now() - REDACTION_RECENTE_MS).toISOString();
  const [{ data: d }, { data: taches }] = await Promise.all([
    supabase.from("offer_drafts").select("kind, status, sent_at, send_error, depose_le").eq("project_id", projectId).eq("company_id", companyId).maybeSingle(),
    supabase.from("jobs").select("id").eq("type", "draft").in("status", ["queued", "running"]).eq("payload->>projectId", projectId).eq("payload->>companyId", companyId).gte("created_at", depuis).limit(1),
  ]);
  const non = refusDeRefaire(d ?? null, (taches ?? []).length > 0);
  if (non) return { error: non };
  try {
    return { jobId: await startJob("draft", { projectId, companyId, refaire: true }, user.id) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
