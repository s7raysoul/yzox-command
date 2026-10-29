import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { GRANTED_DECISIONS, refreshVaudDecisions } from "./camac";
import { FOLLOWUP_DAYS, MAX_PER_RUN, type FollowUpReason } from "./config";
import { writeFollowUp } from "./write";

type Admin = SupabaseClient<Database>;

const CONCURRENCY = 3;

/** Envois qui appellent une relance pour ce motif, du plus récent au plus ancien (identifiants seulement). */
async function candidateIds(admin: Admin, reason: FollowUpReason) {
  const since = new Date(Date.now() - FOLLOWUP_DAYS * 86_400_000).toISOString();
  const ids: string[] = [];
  for (let from = 0; ; from += 1000) {
    let query = admin
      .from("offer_drafts")
      .select("id, projects!inner(source, decision)")
      .eq("status", "envoye")
      .not("recipient_email", "is", null);
    query =
      reason === "sans_reponse"
        ? query.eq("kind", "prise_de_contact").lt("sent_at", since).or("outcome.is.null,outcome.eq.en_attente")
        : query
            .eq("projects.source", "vd_camac")
            .in("projects.decision", [...GRANTED_DECISIONS])
            .or("outcome.is.null,outcome.not.in.(gagne,perdu)");
    const { data, error } = await query
      .order("sent_at", { ascending: false })
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    ids.push(...(data ?? []).map((d) => d.id));
    if (!data || data.length < 1000) break;
  }

  // Sans les envois qui ont déjà leur relance pour ce motif (quel que soit son statut).
  const done = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await admin
      .from("follow_ups")
      .select("draft_id")
      .eq("reason", reason)
      .in("draft_id", ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const f of data ?? []) done.add(f.draft_id);
  }
  return ids.filter((id) => !done.has(id)).map((draftId) => ({ reason, draftId }));
}

/**
 * Tâche quotidienne « followups » : relit les décisions vaudoises, puis rédige les relances à valider
 * (envois sans réponse depuis FOLLOWUP_DAYS jours, permis délivrés). Rien n'est envoyé ici.
 */
export async function runFollowUps(admin: Admin) {
  const deadline = Date.now() + 11 * 60_000;
  const decisions = await refreshVaudDecisions(admin, deadline);
  const errors = decisions.error ? [decisions.error] : [];
  const base = { checked: decisions.checked, granted: decisions.granted, unknown: decisions.unknown };
  if (!process.env.ANTHROPIC_API_KEY) return { skipped: "Clé API Anthropic manquante.", ...base, errors };

  // Permis délivrés d'abord : c'est le moment le plus utile pour proposer un devis.
  const todo = [...(await candidateIds(admin, "permis_delivre")), ...(await candidateIds(admin, "sans_reponse"))];
  const batch = todo.slice(0, MAX_PER_RUN);

  const { data: drafts, error } = await admin
    .from("offer_drafts")
    .select("id, kind, content, sent_at, recipient_email, projects(*), companies(*)")
    .in("id", [...new Set(batch.map((c) => c.draftId))]);
  if (error) throw new Error(error.message);
  const byId = new Map((drafts ?? []).map((d) => [d.id, d]));

  let created = 0;
  let createdGranted = 0;
  let attempted = 0;
  const queue = [...batch];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length > 0 && Date.now() < deadline) {
        const { reason, draftId } = queue.shift()!;
        attempted++;
        const draft = byId.get(draftId);
        if (!draft?.projects || !draft.companies) continue;
        try {
          const text = await writeFollowUp({ reason, draft, project: draft.projects, company: draft.companies });
          const { error: insertError } = await admin.from("follow_ups").upsert(
            { draft_id: draftId, reason, ...text, recipient_email: draft.recipient_email },
            { onConflict: "draft_id,reason", ignoreDuplicates: true },
          );
          if (insertError) throw new Error("Enregistrement de la relance impossible.");
          created++;
          if (reason === "permis_delivre") createdGranted++;
        } catch (e) {
          errors.push((e as Error).message);
        }
      }
    }),
  );

  return { created, createdGranted, ...base, errors: errors.slice(0, 5), remaining: todo.length - attempted };
}
