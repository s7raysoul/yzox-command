"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { fillDraftRecipients } from "@/architects/recipients";
import { PLACEHOLDER_ERROR, hasPlaceholder, readContactContent, type ContactContent } from "@/contacts/content";
import { RECIPIENT_SOURCES, postalLines } from "@/contacts/resolve";
import { CALL_RESPONSES, callFollowUp, sendContact, type CallResponse } from "@/contacts/send";
import { noterPostee } from "@/offers/courrier";
import { formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import type { Database, Json } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { UUID_RE, isEmail } from "@/lib/validation";
import { startContact } from "../../../jobs-actions";

// Message commun d'un chantier : modification, envoi par l'application, envoi noté (messagerie, appel), courrier à poster,
// nouvelle rédaction et mise de côté. L'envoi lui-même est dans src/contacts/send.ts.

export type ContactActionState = { error?: string; message?: string; nextActionOn?: string | null } | null;

type Client = SupabaseClient<Database>;

const CHANNELS = ["email", "courrier", "telephone"];
const KINDS = ["architecte", "requerant", "proprietaire"];
const TEXTS = [
  ["email_subject", 300, "L'objet"],
  ["email_body", 10_000, "Le texte de l'e-mail"],
  ["cover_letter", 20_000, "La lettre"],
  ["call_script", 3_000, "Le script d'appel"],
] as const;
const MAX_COMPANIES = 5;
const MAX_LETTERS = 100;

async function readContact(supabase: Client, contactId: string) {
  const { data } = await supabase
    .from("project_contacts")
    .select(
      "id, project_id, status, channel, recipient_kind, recipient_name, recipient_email, recipient_phone, recipient_address, recipient_source, content, lead_company_id, company_ids, projects(architect_id)",
    )
    .eq("id", contactId)
    .maybeSingle();
  return data;
}

function revalidateContact(projectId: string, sent = false) {
  for (const path of [`/projets/${projectId}/contact`, `/projets/${projectId}`, `/chantiers/${projectId}`, "/chantiers", "/tri", "/tri/courrier", "/a-valider", "/"]) {
    revalidatePath(path);
  }
  if (sent) for (const path of ["/suivi", "/agenda", "/statistiques"]) revalidatePath(path);
}

function field(formData: FormData, name: string) {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : null;
}

/** Adresse postale saisie : une ligne par élément, lignes vides retirées. */
function addressText(value: string) {
  return value
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");
}

/** Brouillons mis de côté par la décision du tri (project_triage.undo.drafts), avec leur statut d'avant. */
function setAsideDrafts(undo: Json | null) {
  const drafts = undo && typeof undo === "object" && !Array.isArray(undo) ? undo.drafts : null;
  if (!Array.isArray(drafts)) return [];
  return drafts.flatMap((d) => {
    if (!d || typeof d !== "object" || Array.isArray(d)) return [];
    const { id, status } = d;
    return typeof id === "string" && UUID_RE.test(id) && (status === "brouillon" || status === "pret") ? [{ id, status }] : [];
  });
}

/** Raison pour laquelle le message ne peut pas aller au courrier ; null s'il est prêt à imprimer. */
function mailBlocker(contact: { channel: string | null; recipient_name: string | null; recipient_address: string | null }, content: ContactContent) {
  if (contact.channel !== "courrier") return "Choisissez d'abord le courrier comme moyen d'envoi.";
  if (!contact.recipient_name?.trim()) return "Indiquez le nom du destinataire.";
  if (!postalLines(contact.recipient_address)) return "Adresse incomplète : complétez-la.";
  if (!content.cover_letter.trim()) return "La lettre est vide : écrivez-la d'abord.";
  if (hasPlaceholder(content.cover_letter)) return PLACEHOLDER_ERROR;
  return null;
}

async function moveToMail(supabase: Client, contactId: string): Promise<ContactActionState> {
  const contact = await readContact(supabase, contactId);
  if (!contact) return { error: "Message introuvable." };
  if (contact.status === "a_imprimer") return { message: "Déjà dans le courrier à poster." };
  if (contact.status !== "pret") return { error: "Seul un message prêt peut aller au courrier." };
  const blocker = mailBlocker(contact, readContactContent(contact.content));
  if (blocker) return { error: blocker };
  const { data, error } = await supabase.from("project_contacts").update({ status: "a_imprimer" }).eq("id", contactId).eq("status", "pret").select("id");
  if (error || !data?.length) return { error: "Enregistrement impossible : réessayez." };
  revalidateContact(contact.project_id);
  return { message: "Ajouté au courrier à poster." };
}

/**
 * Enregistre le message commun : moyen d'envoi, destinataire, entreprises et signataire, textes. Champs du formulaire :
 * channel (« email », « courrier », « telephone » ou vide), recipient_kind, recipient_name, recipient_email,
 * recipient_phone, recipient_address, company_ids (plusieurs), lead_company_id, email_subject, email_body, cover_letter,
 * call_script, save_to_architect (« on » : e-mail et téléphone reportés dans la fiche de l'architecte) ; un champ absent
 * garde sa valeur. intent : « send » envoie ensuite par l'application, « courrier » ajoute au courrier à poster.
 */
export async function saveContact(contactId: string, _prev: ContactActionState, formData: FormData): Promise<ContactActionState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(contactId)) return { error: "Message introuvable." };
  const contact = await readContact(supabase, contactId);
  if (!contact) return { error: "Message introuvable." };
  if (contact.status === "envoye") return { error: "Ce message est déjà parti : il ne peut plus être modifié." };
  if (contact.status === "preparation") return { error: "Rédaction en cours : attendez qu'elle se termine." };
  if (contact.status === "ignore") return { error: "Ce message a été écarté." };

  const channel = formData.has("channel") ? field(formData, "channel") || null : contact.channel;
  if (channel !== null && !CHANNELS.includes(channel)) return { error: "Moyen d'envoi inconnu." };
  const kind = formData.has("recipient_kind") ? field(formData, "recipient_kind") || null : contact.recipient_kind;
  if (kind !== null && !KINDS.includes(kind)) return { error: "Type de destinataire inconnu." };

  const name = formData.has("recipient_name") ? field(formData, "recipient_name") || null : contact.recipient_name;
  if (name && name.length > 200) return { error: "Le nom est trop long (200 caractères au maximum)." };
  const email = formData.has("recipient_email") ? field(formData, "recipient_email") || null : contact.recipient_email;
  if (email && (email.length > 320 || !isEmail(email))) return { error: "L'adresse e-mail n'est pas valide." };
  const phone = formData.has("recipient_phone") ? field(formData, "recipient_phone") || null : contact.recipient_phone;
  if (phone && phone.length > 40) return { error: "Le numéro de téléphone est trop long (40 caractères au maximum)." };
  const address = formData.has("recipient_address") ? addressText(field(formData, "recipient_address") ?? "") || null : contact.recipient_address;
  if (address && address.length > 500) return { error: "L'adresse est trop longue (500 caractères au maximum)." };

  // Entreprises : la signataire d'abord, puis les autres dans l'ordre du formulaire.
  let companyIds = contact.company_ids;
  let leadId = contact.lead_company_id;
  if (formData.has("lead_company_id")) {
    leadId = field(formData, "lead_company_id") ?? "";
    const chosen = [...new Set(formData.getAll("company_ids").map(String))];
    if (chosen.length === 0) return { error: "Choisissez au moins une entreprise." };
    if (chosen.length > MAX_COMPANIES) return { error: `${MAX_COMPANIES} entreprises au maximum par message.` };
    if (!chosen.includes(leadId)) return { error: "L'entreprise qui signe doit faire partie des entreprises cochées." };
    if (chosen.some((id) => !UUID_RE.test(id))) return { error: "Entreprise introuvable." };
    const [{ data: companies }, { data: leadSent }] = await Promise.all([
      supabase.from("companies").select("id, name").in("id", chosen),
      supabase.from("offer_drafts").select("contact_id").eq("project_id", contact.project_id).eq("company_id", leadId).eq("status", "envoye").maybeSingle(),
    ]);
    if ((companies ?? []).length !== chosen.length) return { error: "Entreprise introuvable." };
    // La ligne signataire porte le suivi : une entreprise qui a déjà contacté ce chantier seule ne signe pas (sendContact).
    if (leadSent && leadSent.contact_id !== contact.id) {
      const leadName = companies?.find((c) => c.id === leadId)?.name ?? "Cette entreprise";
      return { error: `${leadName} a déjà contacté ce chantier : choisissez une autre entreprise pour signer.` };
    }
    companyIds = [leadId, ...chosen.filter((id) => id !== leadId)];
  }

  const content = readContactContent(contact.content);
  for (const [key, max, label] of TEXTS) {
    const value = field(formData, key);
    if (value === null) continue;
    if (value.length > max) return { error: `${label} est trop long (${formatCount(max)} caractères au maximum).` };
    content[key] = value;
  }
  // Plus aucun « [à compléter] » : la liste des informations manquantes n'a plus lieu d'être.
  if (!hasPlaceholder(content.email_subject, content.email_body, content.cover_letter, content.call_script)) content.missing_info = [];

  const recipientChanged =
    name !== contact.recipient_name || email !== contact.recipient_email || phone !== contact.recipient_phone || address !== contact.recipient_address;
  // Un message en échec écrit à la main devient prêt ; un message sorti du courrier (autre canal, adresse incomplète) aussi.
  let status = contact.status;
  if (status === "erreur" && (content.email_body || content.cover_letter || content.call_script)) status = "pret";
  if (status === "a_imprimer" && mailBlocker({ channel, recipient_name: name, recipient_address: address }, content)) status = "pret";

  const { data: saved, error } = await supabase
    .from("project_contacts")
    .update({
      channel,
      recipient_kind: kind,
      recipient_name: name,
      recipient_email: email,
      recipient_phone: phone,
      recipient_address: address,
      ...(recipientChanged ? { recipient_source: RECIPIENT_SOURCES.manual } : {}),
      lead_company_id: leadId,
      company_ids: companyIds,
      content: content as unknown as NonNullable<Json>,
      status,
      ...(status !== contact.status ? { error: null } : {}),
    })
    .eq("id", contactId)
    .eq("status", contact.status)
    .select("id");
  if (error) return { error: "Enregistrement impossible." };
  if (!saved?.length) return { error: "Le message a changé entre-temps : rechargez la page." };

  // Coordonnées reportées dans la fiche du bureau (RLS de l'équipe), comme depuis la page de l'architecte.
  let architectNote = "";
  const architectId = contact.projects?.architect_id ?? null;
  if (formData.get("save_to_architect") === "on" && architectId && kind === "architecte" && (email || phone)) {
    const { data: current } = await supabase.from("architects").select("email, phone").eq("id", architectId).maybeSingle();
    const emailChanged = Boolean(email) && email!.toLowerCase() !== (current?.email ?? "");
    const update = {
      ...(emailChanged ? { email: email!.toLowerCase(), email_source_url: null, email_confidence: "manuel" } : {}),
      ...(phone && phone !== current?.phone ? { phone } : {}),
    };
    if (current && Object.keys(update).length > 0) {
      const { error: architectError } = await supabase.from("architects").update(update).eq("id", architectId);
      if (architectError) architectNote = " La fiche de l'architecte n'a pas pu être mise à jour.";
      else {
        architectNote = " Fiche de l'architecte mise à jour.";
        if (emailChanged) await fillDraftRecipients(supabase, architectId);
        revalidatePath(`/architectes/${architectId}`);
        revalidatePath("/architectes");
      }
    }
  }
  revalidateContact(contact.project_id);

  const intent = formData.get("intent");
  if (intent === "send") return sendContactNow(contactId);
  if (intent === "courrier") return moveToMail(supabase, contactId);
  return { message: `Enregistré.${architectNote}` };
}

/** « Envoyer l'e-mail » : part tout de suite depuis l'adresse de l'entreprise qui signe (après confirmation dans la page). */
export async function sendContactNow(contactId: string): Promise<ContactActionState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(contactId)) return { error: "Message introuvable." };
  const contact = await readContact(supabase, contactId);
  if (!contact) return { error: "Message introuvable." };
  const result = await sendContact(supabase, contactId, { via: "app" });
  revalidateContact(contact.project_id, !result.error);
  return result;
}

/**
 * Message parti hors de l'application : par la messagerie (« Oui, il est parti »), ou appel passé avec sa réponse
 * (call.date : jour de la visite ou du rappel, AAAA-MM-JJ).
 */
export async function markContactSent(
  contactId: string,
  via: "messagerie" | "telephone",
  call?: { response: CallResponse; date?: string | null },
): Promise<ContactActionState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(contactId)) return { error: "Message introuvable." };
  if (via !== "messagerie" && via !== "telephone") return { error: "Moyen d'envoi inconnu." };
  const contact = await readContact(supabase, contactId);
  if (!contact) return { error: "Message introuvable." };

  let result;
  if (via === "telephone") {
    if (!call || !CALL_RESPONSES.includes(call.response)) return { error: "Choisissez la réponse obtenue." };
    const followUp = callFollowUp(call.response, call.date ? String(call.date) : null, todayZurich());
    if ("error" in followUp) return { error: followUp.error };
    result = await sendContact(supabase, contactId, { via, ...followUp });
  } else {
    result = await sendContact(supabase, contactId, { via });
  }
  revalidateContact(contact.project_id, !result.error);
  return result;
}

/** « Ajouter au courrier » : la lettre rejoint le courrier à poster (adresse complète et texte sans « [à compléter] »). */
export async function addToMail(contactId: string): Promise<ContactActionState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(contactId)) return { error: "Message introuvable." };
  return moveToMail(supabase, contactId);
}

/** « Retirer du courrier » : la lettre redevient un message prêt. */
export async function removeFromMail(contactId: string): Promise<ContactActionState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(contactId)) return { error: "Message introuvable." };
  const { data, error } = await supabase
    .from("project_contacts")
    .update({ status: "pret" })
    .eq("id", contactId)
    .eq("status", "a_imprimer")
    .select("project_id");
  if (error) return { error: "Enregistrement impossible." };
  if (!data?.length) return { error: "Cette lettre n'est plus dans le courrier à poster." };
  revalidateContact(data[0].project_id);
  return { message: "Retiré du courrier." };
}

/**
 * « Oui, postées » : chaque lettre du courrier à poster est notée envoyée ; son suivi démarre aujourd'hui. ids : les messages
 * communs ; lettres : les lettres par entreprise par la poste (src/offers/courrier.ts, noterPostee).
 */
export async function markLettersPosted(ids: string[], lettres: string[] = []): Promise<ContactActionState> {
  const { supabase } = await requireUser();
  const list = Array.isArray(ids) ? [...new Set(ids.map(String))] : [];
  const parEntreprise = Array.isArray(lettres) ? [...new Set(lettres.map(String))] : [];
  if (list.length + parEntreprise.length === 0) return { error: "Aucune lettre à marquer." };
  if (list.length + parEntreprise.length > MAX_LETTERS || [...list, ...parEntreprise].some((id) => !UUID_RE.test(id))) {
    return { error: "Lettres introuvables." };
  }

  const { data: letters } = list.length > 0 ? await supabase.from("project_contacts").select("id, project_id, status").in("id", list).eq("status", "a_imprimer") : { data: [] };
  let posted = 0;
  const errors: string[] = [];
  for (const id of parEntreprise) {
    const result = await noterPostee(supabase, id);
    if (result.error) errors.push(result.error);
    else posted++;
    if (result.projectId) {
      revalidatePath(`/projets/${result.projectId}`);
      revalidatePath(`/chantiers/${result.projectId}`);
    }
  }
  for (const letter of letters ?? []) {
    const result = await sendContact(supabase, letter.id, { via: "courrier" });
    if (result.error) errors.push(result.error);
    else posted++;
    revalidatePath(`/projets/${letter.project_id}`);
    revalidatePath(`/chantiers/${letter.project_id}`);
    revalidatePath(`/projets/${letter.project_id}/contact`);
  }
  const skipped = list.length - (letters ?? []).length;
  for (const path of ["/tri", "/tri/courrier", "/a-valider", "/", "/chantiers", "/suivi", "/agenda", "/statistiques"]) revalidatePath(path);

  const s = posted > 1 ? "s" : "";
  const message = posted > 0 ? `${posted} lettre${s} marquée${s} comme postée${s} : le suivi démarre aujourd'hui.` : undefined;
  const failed = errors.length + skipped;
  if (failed === 0) return { message };
  const f = failed > 1 ? "s" : "";
  return {
    message,
    error: `${failed} lettre${f} non marquée${f}${errors[0] ? ` : ${errors[0]}` : " : elle n'est plus dans le courrier à poster."}`,
  };
}

/** « Régénérer le message » (ou « Réessayer » après un échec) : le texte actuel sera remplacé par une nouvelle rédaction. */
export async function regenerateContact(contactId: string): Promise<ContactActionState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(contactId)) return { error: "Message introuvable." };
  // Le texte actuel reste en place jusqu'à la nouvelle rédaction : en cas d'échec, il est encore là.
  const { data, error } = await supabase
    .from("project_contacts")
    .update({ status: "preparation", error: null })
    .eq("id", contactId)
    .in("status", ["pret", "a_imprimer", "erreur"])
    .select("project_id");
  if (error) return { error: "Enregistrement impossible." };
  if (!data?.length) return { error: "Ce message ne peut plus être régénéré." };
  const projectId = data[0].project_id;

  const started = await startContact(projectId);
  if (started.error) {
    await supabase.from("project_contacts").update({ status: "erreur", error: started.error }).eq("id", contactId).eq("status", "preparation");
    revalidateContact(projectId);
    return { error: started.error };
  }
  revalidateContact(projectId);
  return { message: "Nouvelle rédaction lancée : le message sera prêt dans une minute environ." };
}

/** « Écarter ce message » : il ne partira pas, et le chantier revient dans la file du tri. */
export async function ignoreContact(contactId: string): Promise<ContactActionState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(contactId)) return { error: "Message introuvable." };
  const { data, error } = await supabase
    .from("project_contacts")
    .update({ status: "ignore" })
    .eq("id", contactId)
    .neq("status", "envoye")
    .select("project_id");
  if (error) return { error: "Enregistrement impossible." };
  if (!data?.length) return { error: "Ce message est déjà parti." };
  const projectId = data[0].project_id;
  // La décision « garder » retient le projet hors de la file : elle est retirée, et les brouillons individuels qu'elle
  // avait mis de côté au profit du message commun reviennent dans « À valider ».
  // Un message commun vient de l'ancien Tri (avant la v4.0) : sa décision, pour tout le chantier, se défait par l'ancien chemin.
  // Si une entreprise a décidé seule depuis (v4.0), la base refuse cet effacement : le chantier garde ses décisions.
  const { data: triage } = await supabase.from("project_triage").select("decision, decided_at, undo").eq("project_id", projectId).maybeSingle();
  let resteGarde = false;
  if (triage?.decision === "garder") {
    const { data: efface, error: effaceError } = await supabase.from("project_triage").delete().eq("project_id", projectId).eq("decided_at", triage.decided_at).select("project_id");
    resteGarde = Boolean(effaceError) || !efface?.length;
    if (!resteGarde) {
      const drafts = setAsideDrafts(triage.undo);
      for (const status of ["brouillon", "pret"] as const) {
        const ids = drafts.filter((d) => d.status === status).map((d) => d.id);
        if (ids.length > 0) await supabase.from("offer_drafts").update({ status }).in("id", ids).eq("project_id", projectId).eq("status", "ignore");
      }
    }
  }
  revalidateContact(projectId);
  revalidatePath("/agenda");
  return {
    message: resteGarde
      ? "Message écarté. Le chantier reste gardé (une entreprise l'a décidé seule) : remettez-le à trier depuis sa page si besoin."
      : "Message écarté : le chantier revient dans le tri.",
  };
}
