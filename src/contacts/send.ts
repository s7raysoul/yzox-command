import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/documents/status";
import type { Database, Json } from "@/lib/database.types";
import { shortDate, todayZurich } from "@/lib/format";
import { isEmail, isIsoDay } from "@/lib/validation";
import { companiesWithMail, sendCompanyEmail } from "@/mail/send";
import type { OfferContent } from "@/offers/draft";
import { CLOSED_OUTCOMES, OUTCOME_CODES, nextMilestones } from "@/offers/outcomes";
import { PLACEHOLDER_ERROR, contactEmail, hasPlaceholder, readContactContent, sentTexts } from "./content";
import { nextActionAfterSend, type SendVia } from "./next-action";

// Envoi du message commun d'un chantier, toujours sur un geste explicite : par l'application (e-mail depuis l'adresse de
// l'entreprise qui signe), ou noté comme parti par la messagerie, par courrier ou par téléphone. Chaque entreprise retenue
// reçoit sa ligne d'envoi (offer_drafts) ; seule la ligne signataire porte le destinataire et la prochaine action.

export const SEND_VIAS: readonly SendVia[] = ["app", "messagerie", "courrier", "telephone"];

/** Réponse notée après un appel. */
export type CallResponse = "interesse" | "visite" | "rappeler" | "injoignable" | "pas_interesse";

export const CALL_RESPONSES: readonly CallResponse[] = ["interesse", "visite", "rappeler", "injoignable", "pas_interesse"];

/** Phrase terminée par un seul point : « le 2 nov. » finit déjà par celui de l'abréviation, « le 5 mai » non. */
function sentence(text: string) {
  return text.endsWith(".") ? text : `${text}.`;
}

/** Jours avant de revenir vers un destinataire intéressé, ou de rappeler un numéro qui ne répondait pas. */
const INTERESTED_DAYS = 3;
const UNREACHABLE_DAYS = 2;

/**
 * Suivi posé par la réponse à un appel : résultat, prochaine action et note. La date est celle choisie pour une visite
 * ou un rappel. null pour nextAction : aucune action à prévoir.
 */
export function callFollowUp(
  response: CallResponse,
  date: string | null,
  today: string,
): { outcome: string; nextAction: string | null; note: string | null } | { error: string } {
  switch (response) {
    case "interesse":
      return { outcome: "reponse", nextAction: addDays(today, INTERESTED_DAYS), note: null };
    case "visite":
    case "rappeler":
      if (!date || !isIsoDay(date) || date < today) return { error: "Choisissez une date à partir d'aujourd'hui." };
      return { outcome: response === "visite" ? "visite" : "en_attente", nextAction: date, note: null };
    case "injoignable":
      return { outcome: "en_attente", nextAction: addDays(today, UNREACHABLE_DAYS), note: sentence(`Pas joignable le ${shortDate(today, today)}`) };
    case "pas_interesse":
      return { outcome: "perdu", nextAction: null, note: null };
  }
}

export type SendContactOptions = {
  via: SendVia;
  /** Résultat du suivi (code de OUTCOMES) ; vide : « en_attente », ou le suivi déjà saisi. */
  outcome?: string;
  /** Prochaine action AAAA-MM-JJ ; null : aucune ; absente : calculée par nextActionAfterSend. */
  nextAction?: string | null;
  note?: string | null;
};

export type SendContactResult = { error?: string; message?: string; nextActionOn?: string | null };

/**
 * Envoie (via « app ») ou note comme parti le message commun, puis écrit une ligne d'envoi par entreprise retenue et passe
 * le message à « envoye ». Idempotente : un message déjà parti rend « Déjà envoyé. ». Tout « [à compléter] » restant dans
 * le texte envoyé bloque l'envoi, comme une entreprise signataire qui a déjà contacté ce chantier seule. Un e-mail en échec
 * laisse le message tel quel, avec l'erreur, sans ligne d'envoi.
 */
export async function sendContact(
  supabase: SupabaseClient<Database>,
  contactId: string,
  { via, outcome, nextAction, note }: SendContactOptions,
): Promise<SendContactResult> {
  if (!SEND_VIAS.includes(via)) return { error: "Moyen d'envoi inconnu." };
  if (outcome !== undefined && !OUTCOME_CODES.includes(outcome)) return { error: "Résultat inconnu." };
  if (nextAction && !isIsoDay(nextAction)) return { error: "Date de la prochaine action invalide." };
  const outcomeNote = note?.trim() || null;
  if (outcomeNote && outcomeNote.length > 2000) return { error: "La note est trop longue (2000 caractères au maximum)." };

  const { data: contact } = await supabase
    .from("project_contacts")
    .select("id, project_id, lead_company_id, company_ids, recipient_email, content, status, projects(kind, inquiry_end, offer_deadline)")
    .eq("id", contactId)
    .maybeSingle();
  if (!contact?.projects) return { error: "Message introuvable." };
  if (contact.status === "envoye") return { message: "Déjà envoyé." };
  if (contact.status === "preparation") return { error: "Le message est encore en préparation." };
  if (contact.status === "ignore") return { error: "Ce message a été écarté." };
  if (contact.status === "erreur") return { error: "La rédaction a échoué : régénérez le message ou écrivez-le." };

  const content = readContactContent(contact.content);
  const texts = sentTexts(via, content);
  if (hasPlaceholder(...texts)) return { error: PLACEHOLDER_ERROR };
  // Un appel peut avoir eu lieu sans script ; un e-mail ou une lettre vides, jamais.
  if (via !== "telephone" && !texts[texts.length - 1].trim()) {
    return { error: via === "courrier" ? "La lettre est vide : écrivez-la d'abord." : "L'e-mail est vide : écrivez-le d'abord." };
  }

  const { data: lead } = await supabase
    .from("companies")
    .select("id, name, legal_name, signature, signatory_name, signatory_role, phone, website")
    .eq("id", contact.lead_company_id)
    .maybeSingle();
  if (!lead) return { error: "Entreprise signataire introuvable." };

  // Lignes d'envoi existantes, lues avant tout envoi : une signataire qui a déjà contacté ce chantier seule ferait
  // recevoir un second e-mail à l'architecte, et garderait sa ligne d'envoi, laissant les lignes membres hors du suivi.
  const { data: existing, error: readError } = await supabase
    .from("offer_drafts")
    .select("company_id, status, contact_id, outcome, outcome_note, replied_at, quoted_at")
    .eq("project_id", contact.project_id)
    .in("company_id", contact.company_ids);
  if (readError) return { error: "Lecture du suivi impossible : réessayez." };
  const byCompany = new Map((existing ?? []).map((d) => [d.company_id, d]));
  const leadRow = byCompany.get(lead.id);
  if (leadRow?.status === "envoye" && leadRow.contact_id !== contact.id) {
    return { error: `${lead.name} a déjà contacté ce chantier : choisissez une autre entreprise pour signer.` };
  }

  const now = new Date().toISOString();
  const recipient = contact.recipient_email?.trim() || null;
  if (via === "app") {
    if (!isEmail(recipient)) return { error: "Indiquez une adresse e-mail valide pour le destinataire." };
    if (!(await companiesWithMail()).has(lead.id)) {
      return { error: "L'envoi d'e-mails n'est pas configuré pour l'entreprise qui signe." };
    }
    // Le message est réservé avant l'envoi : deux membres qui confirment en même temps n'envoient qu'un seul e-mail.
    const { data: reserved, error: reserveError } = await supabase
      .from("project_contacts")
      .update({ status: "envoye", sent_at: now, sent_via: "app", error: null })
      .eq("id", contactId)
      .in("status", ["pret", "a_imprimer"])
      .select("id");
    if (reserveError) return { error: "Enregistrement impossible : réessayez." };
    if (!reserved?.length) {
      const { data: current } = await supabase.from("project_contacts").select("status").eq("id", contactId).maybeSingle();
      return current?.status === "envoye" ? { message: "Déjà envoyé." } : { error: "Le message a changé entre-temps : rechargez la page." };
    }
    try {
      await sendCompanyEmail(lead.id, { to: recipient, ...contactEmail(content, lead) });
    } catch (e) {
      const message = (e as Error).message;
      await supabase.from("project_contacts").update({ status: contact.status, sent_at: null, sent_via: null, error: message }).eq("id", contactId);
      return { error: `Envoi impossible : ${message}` };
    }
  }

  const today = todayZurich();
  const project = contact.projects;
  const deadline = project.offer_deadline ? todayZurich(new Date(project.offer_deadline)) : null;
  const windowEnd = project.kind === "appel_offres" ? deadline : project.inquiry_end;
  const closed = outcome !== undefined && CLOSED_OUTCOMES.includes(outcome);
  const nextActionOn = closed
    ? null
    : nextAction !== undefined
      ? nextAction
      : nextActionAfterSend({ via, sentDay: today, windowEnd, today });

  // Même contenu sur chaque ligne : la page d'un envoi le montre tel qu'il est parti.
  const offerContent: OfferContent = {
    email_subject: content.email_subject,
    email_body: content.email_body,
    cover_letter: content.cover_letter,
    approach: "",
    references_intro: "",
    documents_checklist: [],
    questions: [],
    follow_up: "",
    internal_notes: [],
    missing_info: content.missing_info,
  };
  const emailed = via === "app" || via === "messagerie";

  // Une ligne déjà envoyée (prise de contact individuelle d'un membre) n'est jamais écrasée.
  const rows = contact.company_ids
    .filter((companyId) => byCompany.get(companyId)?.status !== "envoye")
    .map((companyId) => {
      const row = byCompany.get(companyId);
      const isLead = companyId === contact.lead_company_id;
      const rowOutcome = outcome ?? row?.outcome ?? "en_attente";
      return {
        project_id: contact.project_id,
        company_id: companyId,
        kind: "prise_de_contact",
        status: "envoye",
        sent_at: now,
        send_error: null,
        contact_id: contact.id,
        group_member: !isLead,
        content: offerContent as unknown as NonNullable<Json>,
        // Seule la ligne signataire est relancée : elle seule garde l'adresse d'un e-mail.
        recipient_email: isLead && emailed && isEmail(recipient) ? recipient : null,
        // Les lignes membres suivent le résultat de la ligne signataire ; la prochaine action reste sur celle-ci.
        outcome: rowOutcome,
        outcome_note: outcomeNote ?? row?.outcome_note ?? null,
        outcome_updated_at: now,
        next_action_on: isLead ? nextActionOn : null,
        ...nextMilestones({ replied_at: row?.replied_at ?? null, quoted_at: row?.quoted_at ?? null }, rowOutcome, now),
      };
    });
  let recorded = true;
  if (rows.length > 0) {
    const { error } = await supabase.from("offer_drafts").upsert(rows, { onConflict: "project_id,company_id" });
    recorded = !error;
  }

  if (via === "app") {
    // L'e-mail est parti et le message, réservé avant l'envoi, est déjà marqué envoyé : un nouvel essai ne le renverra pas.
    if (!recorded) {
      await supabase.from("project_contacts").update({ error: "Suivi non enregistré." }).eq("id", contact.id);
      return { error: "E-mail envoyé, mais le suivi n'a pas pu être enregistré." };
    }
  } else {
    if (!recorded) return { error: "Enregistrement du suivi impossible : réessayez." };
    const { error: statusError } = await supabase
      .from("project_contacts")
      .update({ status: "envoye", sent_at: now, sent_via: via, error: null })
      .eq("id", contact.id)
      .neq("status", "envoye");
    if (statusError) return { error: "Enregistrement impossible : réessayez." };
  }

  const done = via === "telephone" ? "Appel enregistré." : "Envoyé.";
  return {
    message: nextActionOn ? `${done} ${sentence(`Prochaine action le ${shortDate(nextActionOn, today)}`)}` : done,
    nextActionOn,
  };
}
