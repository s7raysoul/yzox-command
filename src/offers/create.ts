import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { validDocuments } from "@/documents/expiring";
import type { Database, Json } from "@/lib/database.types";
import { decisionPour, parChantier, type LigneTri } from "@/triage/decisions-lues";
import { draftOffer, type OfferKind } from "./draft";
import { ENVOI_EN_COURS, etatEnvoi } from "./texte-envoi";

/** Destinataire proposé : l'adjudicateur pour une offre, l'e-mail connu de l'architecte pour une prise de contact. */
export function recipientFor(
  kind: OfferKind,
  project: { contact_email: string | null; architects: { email: string | null } | null },
) {
  return kind === "offre" ? project.contact_email : (project.architects?.email ?? null);
}

type DraftOptions = {
  /** Préparation automatique : un brouillon existant (envoyé ou non) n'est jamais remplacé. */
  onlyNew?: boolean;
  /** Régénération confirmée par l'utilisateur : remplace aussi un message déjà envoyé, suivi compris. */
  replaceSent?: boolean;
  /** La rédaction par l'IA (les tests en passent une fausse : aucun appel réel). */
  rediger?: typeof draftOffer;
  /**
   * Lettre lancée par « Garder » : enregistrée seulement si le chantier est encore gardé pour cette entreprise, vérifié avant la
   * rédaction, avant l'écriture et juste après (un « Annuler » pendant la rédaction l'arrête : aucune lettre ne reste après coup).
   */
  siGarde?: boolean;
};

/** Le chantier est-il gardé pour cette entreprise (sa décision, sinon celle de tout le chantier) ? Une lecture manquée : non. */
export async function gardePourEntreprise(supabase: SupabaseClient<Database>, projectId: string, companyId: string): Promise<boolean> {
  const { data, error } = await supabase.from("project_company_triage").select("project_id, company_id, decision, cochees").eq("project_id", projectId);
  if (error) return false;
  return decisionPour((data ?? []) as LigneTri[], companyId)?.decision === "garder";
}

/**
 * Refus de régénérer une offre qui porte la marque d'envoi (le texte doit rester celui qui part, ou est peut-être parti) :
 * pendant les cinq premières minutes, attendre la fin de l'envoi ; ensuite, trancher d'abord par les gestes du bandeau.
 */
export const REFUS_EN_COURS = "Un envoi de cette offre est en cours : attendez qu'il se termine avant de la régénérer.";
export const REFUS_NON_CONFIRME =
  "L'envoi de cette offre n'est pas confirmé : elle ne se régénère pas. Répondez d'abord « Oui, il est parti » ou « Renvoyer » sur sa page.";

/** Rédige (ou remplace) le brouillon d'un projet pour une entreprise et l'enregistre. */
export async function createDraft(
  supabase: SupabaseClient<Database>,
  projectId: string,
  companyId: string,
  userId: string | null,
  { onlyNew = false, replaceSent = false, rediger = draftOffer, siGarde = false }: DraftOptions = {},
): Promise<{ error?: string; skipped?: boolean; id?: string }> {
  const { data: existing, error: existingError } = await supabase
    .from("offer_drafts")
    .select("id, status, sent_at, send_error")
    .eq("project_id", projectId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (existingError) return { error: "Lecture du brouillon existant impossible." };
  if (existing && onlyNew) return { skipped: true };
  if (siGarde && !(await gardePourEntreprise(supabase, projectId, companyId))) return { skipped: true };
  if (existing?.send_error === ENVOI_EN_COURS) {
    return { error: etatEnvoi({ ...existing, status: "envoye" }) === "en_cours" ? REFUS_EN_COURS : REFUS_NON_CONFIRME };
  }
  if (existing?.status === "envoye" && !replaceSent) return { error: "Ce message a déjà été envoyé : il n'est pas remplacé." };

  const [{ data: project }, { data: company }, { data: analysis }, { data: match }, { data: dossier }, documents] = await Promise.all([
    supabase.from("projects").select("*, architects(email)").eq("id", projectId).maybeSingle(),
    supabase.from("companies").select("*").eq("id", companyId).maybeSingle(),
    supabase.from("project_analyses").select("summary").eq("project_id", projectId).maybeSingle(),
    supabase.from("project_matches").select("reason").eq("project_id", projectId).eq("company_id", companyId).maybeSingle(),
    supabase.from("tender_dossiers").select("status, extraction").eq("project_id", projectId).maybeSingle(),
    validDocuments(supabase, companyId),
  ]);
  if (!project || !company) return { error: "Projet ou entreprise introuvable." };

  const kind = project.kind === "appel_offres" ? "offre" : "prise_de_contact";
  try {
    const result = await rediger({
      kind,
      project,
      company,
      analysisSummary: analysis?.summary ?? null,
      matchReason: match?.reason ?? null,
      dossierFiche: dossier?.status === "done" ? dossier.extraction : null,
      // Attestations valables du dossier administratif : l'IA les coche dans la liste des pièces de l'offre.
      documents: kind === "offre" ? documents : undefined,
    });
    const ligne = {
      project_id: projectId,
      company_id: companyId,
      kind,
      status: "brouillon",
      content: result.content as unknown as NonNullable<Json>,
      model: result.model,
      input_tokens: result.usage.input,
      output_tokens: result.usage.output,
      created_by: userId,
      recipient_email: recipientFor(kind, project),
      sent_at: null,
      send_error: null,
      // Un brouillon régénéré repart de zéro, suivi commercial compris.
      outcome: null,
      outcome_amount: null,
      outcome_note: null,
      next_action_on: null,
      outcome_updated_at: null,
      replied_at: null,
      quoted_at: null,
      // Un brouillon régénéré redevient un envoi individuel, détaché d'un message commun.
      contact_id: null,
      group_member: false,
    };
    if (existing) {
      // Remplacement : seulement si l'offre est encore celle lue avant la rédaction (même statut, même date d'envoi, même
      // erreur). Un envoi parti pendant la minute de rédaction (marque posée, ou envoi noté) n'est jamais écrasé.
      let remplace = supabase.from("offer_drafts").update(ligne).eq("id", existing.id).eq("status", existing.status);
      remplace = existing.sent_at === null ? remplace.is("sent_at", null) : remplace.eq("sent_at", existing.sent_at);
      remplace = existing.send_error === null ? remplace.is("send_error", null) : remplace.eq("send_error", existing.send_error);
      const { data: remplacee, error } = await remplace.select("id");
      if (error) return { error: "Enregistrement du brouillon impossible." };
      if (!remplacee?.length) return { error: "Cette offre a changé pendant la rédaction (un envoi est peut-être parti) : rien n'est remplacé. Rechargez la page." };
      // Un brouillon régénéré n'a plus été envoyé : ses relances sont caduques.
      await supabase.from("follow_ups").delete().eq("draft_id", existing.id);
      return {};
    }
    // Lettre de « Garder » : plus gardé pour l'entreprise (geste annulé pendant la rédaction) : rien n'est enregistré.
    if (siGarde && !(await gardePourEntreprise(supabase, projectId, companyId))) return { skipped: true };
    // Aucune offre au départ : on crée, sans jamais écraser un brouillon apparu entre-temps (une autre rédaction, un autre
    // écran, voire un envoi déjà parti de ce brouillon).
    const { data: cree, error } = await supabase
      .from("offer_drafts")
      .upsert(ligne, { onConflict: "project_id,company_id", ignoreDuplicates: true })
      .select("id");
    if (error) return { error: "Enregistrement du brouillon impossible." };
    if (!cree?.length) return onlyNew ? { skipped: true } : { error: "Un brouillon a été créé entre-temps pour cette entreprise : rien n'est remplacé. Rechargez la page." };
    // Lettre de « Garder » : un « Annuler » a pu passer entre la vérification et l'écriture. Plus gardé pour l'entreprise :
    // la lettre qu'on vient d'écrire (elle seule, jamais retouchée ni partie) est retirée.
    if (siGarde && !(await gardePourEntreprise(supabase, projectId, companyId))) {
      await supabase.from("offer_drafts").delete().eq("id", cree[0].id).eq("status", "brouillon").is("sent_at", null);
      return { skipped: true };
    }
    // L'identifiant de la lettre créée : la tâche le garde, pour que seul « Annuler » de son « Garder » puisse la retirer.
    return { id: cree[0].id };
  } catch (e) {
    return {
      error: e instanceof Anthropic.APIError ? `Erreur du service d'IA (${e.status ?? "réseau"}) : réessayez.` : (e as Error).message,
    };
  }
}

/**
 * Brouillons préparés automatiquement chaque matin : chaque opportunité vaudoise pertinente ou très pertinente
 * (choix de l'utilisateur du 28.10.2026). Les autres cantons restent disponibles à la demande.
 */
export const AUTO_DRAFTS = { cantons: ["VD"], minScore: 2, sinceDays: 3 };

const CHUNK = 200;

type PrepareOptions = {
  perCompany?: number;
  maxTotal?: number;
  sinceDays?: number;
  concurrency?: number;
  minScore?: number;
  cantons?: string[];
  companyId?: string;
};

/**
 * Prépare les brouillons des projets pertinents récents qui n'en ont pas encore, pour remplir la page « À valider » ;
 * jamais pour un projet écarté ou reporté au tri, ni pour un projet déjà confié à un message commun.
 */
export async function prepareTopDrafts(
  supabase: SupabaseClient<Database>,
  userId: string | null,
  { perCompany = 2, maxTotal = 6, sinceDays = 7, concurrency = 3, minScore = 3, cantons, companyId }: PrepareOptions = {},
) {
  const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString().slice(0, 10);
  let companiesQuery = supabase.from("companies").select("id").eq("is_active", true);
  if (companyId) companiesQuery = companiesQuery.eq("id", companyId);
  const { data: companies } = await companiesQuery;
  const todo: { projectId: string; companyId: string }[] = [];

  for (const company of companies ?? []) {
    let matchesQuery = supabase
      .from("project_matches")
      .select("project_id")
      .eq("company_id", company.id)
      .gte("score", minScore)
      .gte("published_on", since)
      // Communes prioritaires de l'entreprise d'abord, puis les plus pertinents et les plus récents.
      .order("priority", { ascending: false })
      .order("score", { ascending: false })
      .order("published_on", { ascending: false })
      .limit(500);
    if (cantons) matchesQuery = matchesQuery.in("canton", cantons);
    const { data: matches } = await matchesQuery;
    const ids = [...new Set((matches ?? []).flatMap((m) => (m.project_id ? [m.project_id] : [])))];

    // Brouillons existants des seuls projets candidats : une lecture de tous les brouillons de l'entreprise
    // serait tronquée à 1000 lignes et ferait régénérer des brouillons déjà envoyés. Même lecture pour le tri (décisions par
    // entreprise : écartés ou reportés pour elle) et les messages communs actifs (tout statut sauf « ignore »).
    const done = new Set<string>();
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK);
      const [drafts, triage, contacts] = await Promise.all([
        supabase.from("offer_drafts").select("project_id").eq("company_id", company.id).in("project_id", chunk),
        supabase.from("project_company_triage").select("project_id, company_id, decision, cochees").in("project_id", chunk),
        supabase.from("project_contacts").select("project_id").neq("status", "ignore").in("project_id", chunk),
      ]);
      if (drafts.error) throw new Error(`Lecture des brouillons impossible : ${drafts.error.message}`);
      if (triage.error) throw new Error(`Lecture du tri impossible : ${triage.error.message}`);
      if (contacts.error) throw new Error(`Lecture des messages communs impossible : ${contacts.error.message}`);
      for (const d of [...(drafts.data ?? []), ...(contacts.data ?? [])]) done.add(d.project_id);
      // Écarté ou reporté pour cette entreprise (sa décision, sinon celle de tout le chantier) : pas de brouillon pour elle.
      for (const [projectId, lignes] of parChantier((triage.data ?? []) as LigneTri[])) {
        const pour = decisionPour(lignes, company.id)?.decision;
        if (pour === "ecarter" || pour === "plus_tard") done.add(projectId);
      }
    }
    for (const projectId of ids.filter((id) => !done.has(id)).slice(0, perCompany)) {
      todo.push({ projectId, companyId: company.id });
    }
  }

  // Quelques rédactions en parallèle pour que le passage ne dure pas trop longtemps.
  let created = 0;
  const errors: string[] = [];
  const queue = todo.slice(0, maxTotal);
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        const result = await createDraft(supabase, item.projectId, item.companyId, userId, { onlyNew: true });
        if (result.error) errors.push(result.error);
        else if (!result.skipped) created++;
      }
    }),
  );
  return { created, errors, remaining: Math.max(0, todo.length - maxTotal) };
}
