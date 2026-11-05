import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/documents/status";
import { FOLLOWUP_DAYS } from "@/followups/config";
import type { Database } from "@/lib/database.types";
import { shortDate, todayZurich } from "@/lib/format";
import { sendCompanyEmail } from "@/mail/send";
import type { OfferContent, OfferKind } from "./draft";
import { outgoingEmail } from "./emails";
import { draftBlockers, type DraftBlocker, type ReadinessRow } from "./readiness";

/**
 * Refus d'un envoi individuel quand un message commun encore à envoyer (en préparation, prêt, au courrier ou en échec)
 * couvre déjà cette entreprise sur ce chantier : l'architecte ne reçoit qu'un seul message. null : rien ne s'y oppose.
 */
export async function commonMessageBlocker(supabase: SupabaseClient<Database>, projectId: string, companyId: string) {
  const { data, error } = await supabase
    .from("project_contacts")
    .select("id")
    .eq("project_id", projectId)
    .in("status", ["preparation", "pret", "a_imprimer", "erreur"])
    .contains("company_ids", [companyId])
    .limit(1);
  if (error) return "Vérification du message commun impossible : réessayez.";
  return data.length > 0 ? "Un message commun est prévu pour ce chantier : envoyez-le depuis le Tri ou À valider." : null;
}

/** « il reste 2 trous à remplir dans la lettre. » */
function holesText(holes: number) {
  return `il reste ${holes} trou${holes > 1 ? "s" : ""} à remplir dans la lettre.`;
}

/** Fin de phrase de « Ce brouillon ne peut plus partir : … » pour la première cause de draft_readiness. */
function blockerText(blocker: DraftBlocker, row: ReadinessRow) {
  const kind = row.kind;
  switch (blocker.cause) {
    case "fenetre": {
      // Lexique de l'échelle du temps ; « 30 oct. » finit déjà par un point.
      const day = shortDate(blocker.closedOn) ?? blocker.closedOn;
      return `${kind === "offre" ? "délai d'offre passé" : "enquête close"} le ${day}${day.endsWith(".") ? "" : "."}`;
    }
    case "message_commun":
      return "un message commun part déjà pour ce chantier.";
    case "destinataire":
      return "il manque le destinataire.";
    case "texte":
      // Prise de contact : sa lettre (e-mail et courrier) ne part qu'à zéro trou ; une offre n'envoie que ses questions.
      if (kind === "prise_de_contact" && row.holes > 0) return holesText(row.holes);
      if (blocker.placeholders > 0) {
        return `il reste ${blocker.placeholders} passage${blocker.placeholders > 1 ? "s" : ""} à compléter dans le texte.`;
      }
      return kind === "offre" ? "il manque les questions à l'adjudicateur." : "il manque le texte de l'e-mail.";
  }
}

/**
 * Cause qui empêche un brouillon de partir, lue dans draft_readiness(today, draftId) (la seule définition de « peut partir ») ;
 * null s'il peut partir. Appelée par sendSavedDraft (avant l'e-mail) et markDraftSent : une action rejouée ou un ancien
 * onglet ne fait jamais partir un brouillon bloqué. Un brouillon qui n'est plus ouvert (déjà parti, écarté) est refusé aussi.
 */
export async function draftSendBlocker(supabase: SupabaseClient<Database>, draftId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc("draft_readiness", { p_today: todayZurich(), p_draft: draftId });
  if (error) return "Vérification du brouillon impossible : réessayez.";
  const row = data?.[0] as ReadinessRow | undefined;
  if (row) {
    const first = draftBlockers(row)[0];
    if (first) return `Ce brouillon ne peut plus partir : ${blockerText(first, row)}`;
    // Prise de contact à l'e-mail complet dont le courrier garde un trou : sendable est faux sans cause d'envoi.
    if (!row.sendable) return `Ce brouillon ne peut plus partir : ${row.holes > 0 ? holesText(row.holes) : "il n'est pas prêt."}`;
    return null;
  }
  // Aucune ligne : le brouillon n'est plus ouvert (draft_readiness ne lit que « brouillon » et « prêt »).
  const { data: draft } = await supabase.from("offer_drafts").select("status").eq("id", draftId).maybeSingle();
  if (!draft) return "Brouillon introuvable.";
  return draft.status === "envoye" ? "Ce brouillon est déjà parti." : "Ce brouillon a été écarté.";
}

/**
 * Écritures d'un envoi : statut « envoyé », suivi « en attente » (sans écraser un suivi déjà saisi) et prochaine action le
 * jour où une relance devient utile (sauf date déjà prévue). onlyOpen : seulement un brouillon encore ouvert (envoi noté
 * depuis la messagerie, qu'un second toucher ne note pas deux fois). Renvoie la prochaine action, ou null si rien n'a changé.
 */
async function recordSent(
  supabase: SupabaseClient<Database>,
  draftId: string,
  draft: { outcome: string | null; next_action_on: string | null },
  onlyOpen: boolean,
) {
  const now = new Date().toISOString();
  const nextActionOn = draft.next_action_on ?? addDays(todayZurich(), FOLLOWUP_DAYS);
  const update = supabase
    .from("offer_drafts")
    .update({
      status: "envoye",
      sent_at: now,
      send_error: null,
      ...(draft.outcome ? {} : { outcome: "en_attente", outcome_updated_at: now }),
      ...(draft.next_action_on ? {} : { next_action_on: nextActionOn }),
    })
    .eq("id", draftId);
  const { data, error } = await (onlyOpen ? update.in("status", ["brouillon", "pret"]) : update).select("id");
  return error || !data?.length ? null : nextActionOn;
}

/**
 * Envoie un brouillon tel qu'il est enregistré, depuis l'adresse de l'entreprise, puis le marque comme envoyé. Refuse
 * d'abord, avant l'e-mail, un brouillon que draft_readiness déclare bloqué. resend : « Renvoyer » un brouillon déjà parti
 * (éditeur du brouillon) ; la définition ne couvrant que les brouillons ouverts, seul le message commun est alors vérifié.
 */
export async function sendSavedDraft(
  supabase: SupabaseClient<Database>,
  draftId: string,
  { resend = false }: { resend?: boolean } = {},
): Promise<{ error?: string; message?: string }> {
  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("kind, status, content, recipient_email, project_id, company_id, outcome, next_action_on, projects(*), companies(*)")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft?.projects || !draft.companies) return { error: "Brouillon introuvable." };
  const blocker =
    resend && draft.status === "envoye"
      ? await commonMessageBlocker(supabase, draft.project_id, draft.company_id)
      : await draftSendBlocker(supabase, draftId);
  if (blocker) return { error: blocker };
  if (!draft.recipient_email) return { error: "Indiquez l'adresse du destinataire." };

  const email = outgoingEmail(draft.kind as OfferKind, draft.content as unknown as OfferContent, draft.projects, draft.companies);
  if (!email) return { error: "Aucune question à envoyer." };
  try {
    await sendCompanyEmail(draft.company_id, { to: draft.recipient_email, ...email });
  } catch (e) {
    const message = (e as Error).message;
    await supabase.from("offer_drafts").update({ send_error: message }).eq("id", draftId);
    return { error: `Envoi impossible : ${message}` };
  }
  await recordSent(supabase, draftId, draft, false);
  return { message: `Envoyé à ${draft.recipient_email}.` };
}

/**
 * Envoi noté sans passer par l'application (messagerie du patron, « Oui, il est parti ») : mêmes écritures que
 * sendSavedDraft après l'e-mail. L'appelant vérifie d'abord draftSendBlocker.
 */
export async function recordDraftSent(supabase: SupabaseClient<Database>, draftId: string): Promise<{ error?: string; message?: string }> {
  const { data: draft } = await supabase.from("offer_drafts").select("outcome, next_action_on").eq("id", draftId).maybeSingle();
  if (!draft) return { error: "Brouillon introuvable." };
  const nextActionOn = await recordSent(supabase, draftId, draft, true);
  if (!nextActionOn) return { error: "Enregistrement impossible : ce brouillon est peut-être déjà noté comme parti." };
  const day = shortDate(nextActionOn) ?? nextActionOn;
  return { message: `Envoi noté. Prochaine action le ${day}${day.endsWith(".") ? "" : "."}` };
}
