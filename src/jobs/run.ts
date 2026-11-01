import { analyzePending } from "@/analysis/analyze";
import { runArchitectsJob } from "@/architects/job";
import { ACTIVE_SOURCES } from "@/collectors";
import { runCollectors } from "@/collectors/run";
import type { SourceCode } from "@/collectors/types";
import { runContactJob } from "@/contacts/job";
import { runDigest } from "@/digest/send";
import { cleanupDossierPlans } from "@/dossiers/plans";
import { processDossier } from "@/dossiers/process";
import { runEstimate } from "@/estimates/run";
import { runFollowUps } from "@/followups/run";
import type { Json } from "@/lib/database.types";
import { geocodeMissingCompanies } from "@/lib/geocode";
import { createAdminClient } from "@/lib/supabase/admin";
import { AUTO_DRAFTS, createDraft, prepareTopDrafts } from "@/offers/create";
import { alertMissedBatches, alertNewProjects } from "@/push/send";
import { cleanupQuotes } from "@/quotes/cleanup";
import { runQuote } from "@/quotes/run";

export type JobType = "collect" | "dossier" | "draft" | "drafts" | "daily" | "followups" | "architects" | "digest" | "estimate" | "quote" | "contact";

type Payload = {
  projectId?: string;
  companyId?: string;
  paths?: string[];
  path?: string;
  sources?: SourceCode[];
  architectId?: string;
  quoteId?: string;
  test?: boolean;
  /** Collecte lancée par une tâche « daily » : la dernière du lot envoie l'alerte des nouveaux projets. */
  daily?: string;
};

/**
 * Crée une tâche de fond et la déclenche.
 * Sur Netlify : appel de la fonction d'arrière-plan (jusqu'à 15 minutes).
 * En local : exécution dans le processus du serveur, sans attendre la fin.
 */
export async function startJob(type: JobType, payload: Payload, userId: string | null) {
  const supabase = createAdminClient();
  const { data: job, error } = await supabase
    .from("jobs")
    .insert({ type, payload: payload as NonNullable<Json>, created_by: userId })
    .select("id")
    .single();
  if (error || !job) throw new Error("Impossible de créer la tâche.");

  // En production (APP_URL et JOB_SECRET définis sur Netlify) ; en local ces variables sont absentes.
  const siteUrl = process.env.APP_URL;
  if (siteUrl && process.env.JOB_SECRET) {
    // Une fonction d'arrière-plan répond toujours 202 ; toute autre réponse (redirection, erreur) signale un problème.
    const res = await fetch(`${siteUrl}/.netlify/functions/jobs-background`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/json", "x-job-secret": process.env.JOB_SECRET ?? "" },
      body: JSON.stringify({ jobId: job.id }),
    });
    if (res.status !== 202) {
      await supabase.from("jobs").update({ status: "error", error: `Déclenchement impossible (HTTP ${res.status}).` }).eq("id", job.id);
      throw new Error(`Déclenchement de la tâche impossible (${res.status}).`);
    }
  } else {
    void executeJob(job.id);
  }
  return job.id;
}

/** Exécute une tâche et enregistre son résultat (ou son erreur). */
export async function executeJob(jobId: string) {
  const supabase = createAdminClient();
  const { data: job } = await supabase.from("jobs").select("*").eq("id", jobId).maybeSingle();
  if (!job || job.status !== "queued") return;
  await supabase.from("jobs").update({ status: "running", started_at: new Date().toISOString() }).eq("id", jobId);

  try {
    const payload = job.payload as Payload;
    let result: unknown;
    switch (job.type as JobType) {
      case "collect": {
        const summaries = await runCollectors(payload.sources ?? ACTIVE_SOURCES);
        const analysis = process.env.ANTHROPIC_API_KEY
          ? await analyzePending({ limit: 600, sources: payload.sources })
          : null;
        result = { summaries, analysis };
        break;
      }
      case "dossier":
        result = await processDossier(payload.projectId!, payload.paths ?? [], job.created_by);
        break;
      case "draft": {
        // Bouton « Préparer » ou « Régénérer » : demande explicite, confirmée dans la page pour un message déjà envoyé.
        const { error } = await createDraft(supabase, payload.projectId!, payload.companyId!, job.created_by, { replaceSent: true });
        if (error) throw new Error(error);
        result = { projectId: payload.projectId, companyId: payload.companyId };
        break;
      }
      case "drafts": {
        // Règles automatiques (AUTO_DRAFTS) : une tâche par entreprise, en parallèle, pour rester sous les 15 minutes.
        if (!payload.companyId) {
          const { data: companies } = await supabase.from("companies").select("id").eq("is_active", true);
          // 45 minutes après la collecte du matin : son alerte, si une collecte arrêtée en route l'a retenue.
          const alerts = await alertMissedBatches(supabase).catch((e) => console.error("Rattrapage des alertes impossible :", e));
          result = { started: await Promise.all((companies ?? []).map((c) => startJob("drafts", { companyId: c.id }, job.created_by))), alerts };
          break;
        }
        result = await prepareTopDrafts(supabase, job.created_by, {
          ...AUTO_DRAFTS,
          companyId: payload.companyId,
          perCompany: 80,
          maxTotal: 80,
          concurrency: 4,
        });
        break;
      }
      case "daily": {
        // Chaque matin : une tâche de collecte par source, pour rester sous les 15 minutes d'une tâche de fond.
        const started = await Promise.all(ACTIVE_SOURCES.map((s) => startJob("collect", { sources: [s], daily: jobId }, null)));
        // Puis position des localités de base encore inconnues (rayon d'intervention), sans bloquer la collecte.
        const geocoded = await geocodeMissingCompanies(supabase).catch(() => null);
        // Devis sur plans : lectures interrompues passées en échec et plans abandonnés supprimés du stockage.
        const quotes = await cleanupQuotes(supabase).catch(() => null);
        // Plans gardés des dossiers d'appel d'offres : supprimés après 120 jours, ou dès que leur projet n'existe plus.
        const dossierPlans = await cleanupDossierPlans(supabase).catch(() => null);
        result = { started, geocoded: geocoded?.updated ?? null, quotes, dossierPlans };
        break;
      }
      case "followups":
        // Relances à valider : envois sans réponse et permis délivrés (Vaud). Rien n'est envoyé.
        result = await runFollowUps(supabase);
        break;
      case "architects":
        // Carnet des architectes : liens projet → bureau et recherche des e-mails manquants. Rien n'est envoyé.
        result = await runArchitectsJob(supabase, payload);
        break;
      case "digest":
        // Récapitulatif du matin : e-mail interne à l'équipe (le seul envoi automatique).
        result = await runDigest(supabase, { test: payload.test === true });
        break;
      case "estimate":
        // Aide au chiffrage : série de prix rapprochée de la bibliothèque de prix de l'entreprise.
        result = await runEstimate(
          supabase,
          { projectId: payload.projectId!, companyId: payload.companyId!, path: payload.path! },
          job.created_by,
        );
        break;
      case "quote":
        // Devis sur plans : postes et quantités lus sur les plans, prix repris de la bibliothèque de l'entreprise.
        result = await runQuote(supabase, { quoteId: payload.quoteId! });
        break;
      case "contact":
        // Tri des chantiers : message commun d'un projet gardé, rédigé (ou repris d'un brouillon). Rien n'est envoyé.
        result = await runContactJob(supabase, payload.projectId!);
        break;
    }
    await supabase
      .from("jobs")
      .update({ status: "done", result: (result ?? null) as Json, finished_at: new Date().toISOString() })
      .eq("id", jobId);
  } catch (e) {
    await supabase
      .from("jobs")
      .update({ status: "error", error: (e as Error).message, finished_at: new Date().toISOString() })
      .eq("id", jobId);
  }

  // Après l'enregistrement du statut, pour que la dernière collecte du lot se sache la dernière. Une alerte qui échoue
  // ne change rien au résultat de la collecte.
  const daily = (job.payload as Payload).daily;
  if (job.type === "collect" && daily) {
    await alertNewProjects(supabase, daily).catch((e) => console.error("Alerte des nouveaux projets impossible :", e));
  }
}
