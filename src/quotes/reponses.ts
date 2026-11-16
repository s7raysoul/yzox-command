import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { longDate } from "@/lib/format";
import { isEmail, UUID_RE } from "@/lib/validation";
import { masquerAdresses, sendCompanyEmail } from "@/mail/send";
import { refusDesCrochets } from "@/offers/crochets";
import { signatureBlock } from "@/offers/emails";
import { ENVOI_EN_COURS, etatEnvoi } from "@/offers/texte-envoi";
import { createAdminClient } from "@/lib/supabase/admin";
import { phraseDuRefus } from "./refus-de-la-base";

// Répondre par e-mail à la question qu'un client a posée sur la page de son devis (troisième vague). Préparée par le patron,
// gardée dans quote_message_replies, puis envoyée seulement par son geste, par le chemin protégé des lettres et des
// relances : refus des crochets, réservation avant l'e-mail (deux appuis : un seul e-mail), « Envoi non confirmé » après
// une erreur incertaine. Un e-mail de plus chez un tiers : l'envoi est ÉTEINT tant que REPONSES_AUX_CLIENTS ne vaut pas
// « 1 » (accord du patron à demander) ; la réponse préparée est gardée.

type Client = SupabaseClient<Database>;
export type Transport = (companyId: string, email: { to: string; subject: string; text: string }) => Promise<unknown>;

export const REPONSES_ETEINTES =
  "La réponse par e-mail n'est pas encore ouverte : elle attend l'accord du patron. Votre réponse est gardée ; appelez le client ou répondez-lui depuis votre messagerie.";

/** L'envoi des réponses est-il ouvert ? (variable REPONSES_AUX_CLIENTS = « 1 », posée après l'accord du patron). */
export function reponsesOuvertes(env: Record<string, string | undefined> = process.env) {
  return env.REPONSES_AUX_CLIENTS === "1";
}

/** Ce que le client reçoit, mot pour mot : objet, puis la réponse, sa question rappelée, la signature de l'entreprise. */
export function emailDeReponse(r: { number: string; question: string; poseeLe: string; reponse: string; signature: string }) {
  return {
    subject: `Re : votre question sur le devis n° ${r.number}`,
    text: `${r.reponse.trim()}\n\nVotre question du ${longDate(r.poseeLe)} :\n« ${r.question.trim()} »\n\n${r.signature}`,
  };
}

async function lireMessage(supabase: Client, messageId: string) {
  const { data } = await supabase
    .from("quote_messages")
    .select("id, quote_id, kind, body, created_at, handled_at, quotes(company_id, number, sent_to, client_email, companies(*))")
    .eq("id", messageId)
    .maybeSingle();
  return data;
}

/** Prépare (ou change) la réponse à une question ; rien ne part. Rend son identifiant. */
export async function preparerReponse(
  supabase: Client,
  userId: string,
  messageId: string,
  texte: string,
): Promise<{ error: string } | { replyId: string; companyId: string; quoteId: string }> {
  if (!UUID_RE.test(messageId)) return { error: "Question introuvable." };
  const reponse = typeof texte === "string" ? texte.replace(/\r\n?/g, "\n").trim() : "";
  if (!reponse) return { error: "Écrivez la réponse." };
  if (reponse.length > 5000) return { error: "La réponse est trop longue (5000 caractères au maximum)." };
  const m = await lireMessage(supabase, messageId);
  if (!m?.quotes) return { error: "Question introuvable." };
  if (m.kind !== "question" || !m.body) return { error: "Ce message n'est pas une question." };
  const to = [m.quotes.sent_to, m.quotes.client_email].find((e) => isEmail(e)) ?? null;
  const { data: deja } = await supabase.from("quote_message_replies").select("id, status, send_error").eq("message_id", messageId).maybeSingle();
  if (deja?.status === "envoye") return { error: deja.send_error === ENVOI_EN_COURS ? "La réponse est en cours d'envoi." : "La réponse à cette question est déjà partie." };
  if (deja) {
    const { error } = await supabase.from("quote_message_replies").update({ body: reponse, recipient_email: to }).eq("id", deja.id).eq("status", "a_valider");
    if (error) return { error: phraseDuRefus(error) ?? "Enregistrement impossible. Réessayez." };
    return { replyId: deja.id, companyId: m.quotes.company_id, quoteId: m.quote_id };
  }
  const { data, error } = await supabase
    .from("quote_message_replies")
    .insert({ message_id: messageId, quote_id: m.quote_id, body: reponse, recipient_email: to, created_by: userId })
    .select("id")
    .single();
  if (error || !data) return { error: "Enregistrement impossible. Réessayez." };
  return { replyId: data.id, companyId: m.quotes.company_id, quoteId: m.quote_id };
}

/**
 * Envoie la réponse préparée, après le geste du patron. Éteint sans REPONSES_AUX_CLIENTS = « 1 ». Puis la question est
 * marquée traitée.
 */
export async function envoyerReponse(
  supabase: Client,
  userId: string,
  replyId: string,
  {
    envoyer = sendCompanyEmail as Transport,
    ouvert = reponsesOuvertes(),
    admin,
  }: { envoyer?: Transport; ouvert?: boolean; /** Clé de service (la seule qui note une réponse partie) ; les tests en passent une fausse. */ admin?: Client } = {},
): Promise<{ error?: string; message?: string }> {
  if (!ouvert) return { error: REPONSES_ETEINTES };
  // État, date et erreur d'envoi : écrits par le serveur seulement (la base refuse la session de l'équipe, 42501).
  const serveur = admin ?? createAdminClient();
  if (!UUID_RE.test(replyId)) return { error: "Réponse introuvable." };
  const { data: r } = await supabase.from("quote_message_replies").select("id, message_id, body, recipient_email, status, sent_at, send_error").eq("id", replyId).maybeSingle();
  if (!r) return { error: "Réponse introuvable." };
  const etat = etatEnvoi(r);
  if (etat) return { error: etat === "en_cours" ? "La réponse est déjà en cours d'envoi : rien n'est reparti." : "Envoi non confirmé : vérifiez la copie dans votre boîte, puis répondez « Oui, elle est partie ». Rien n'est reparti." };
  if (r.status !== "a_valider") return { error: "La réponse à cette question est déjà partie." };
  if (!isEmail(r.recipient_email)) return { error: "Aucune adresse e-mail pour ce client : appelez-le." };
  const m = await lireMessage(supabase, r.message_id);
  if (!m?.quotes?.companies || !m.body) return { error: "Question introuvable." };
  const signature = signatureBlock(m.quotes.companies);
  const crochets = refusDesCrochets([r.body], signature);
  if (crochets) return { error: crochets };
  const email = emailDeReponse({ number: m.quotes.number, question: m.body, poseeLe: m.created_at, reponse: r.body, signature });

  const reserveLe = new Date().toISOString();
  const { data: reserve, error: reserveError } = await serveur
    .from("quote_message_replies")
    .update({ status: "envoye", sent_at: reserveLe, send_error: ENVOI_EN_COURS })
    .eq("id", replyId)
    .eq("status", "a_valider")
    .select("id");
  if (reserveError) return { error: "Enregistrement impossible : réessayez. Rien n'est parti." };
  if (!reserve?.length) return { error: "La réponse a changé entre-temps (un envoi est peut-être parti) : rechargez la page. Rien n'est parti." };
  try {
    await envoyer(m.quotes.company_id, { to: r.recipient_email!, ...email });
  } catch (e) {
    const message = (e as Error).message;
    if ((e as { moment?: unknown }).moment === "incertain") {
      return { error: `Le serveur d'envoi a répondu une erreur après avoir peut-être reçu la réponse : vérifiez la copie dans votre boîte, puis répondez « Oui, elle est partie ». Rien n'est reparti. Réponse du serveur : ${masquerAdresses(message)}` };
    }
    await serveur.from("quote_message_replies").update({ status: "a_valider", sent_at: null, send_error: message }).eq("id", replyId).eq("sent_at", reserveLe);
    if ((e as { adresseRefusee?: unknown }).adresseRefusee === true) return { error: `${message} Corrigez l'adresse du client.` };
    return { error: `La réponse n'est pas partie : ${message}` };
  }
  await serveur.from("quote_message_replies").update({ send_error: null }).eq("id", replyId).eq("sent_at", reserveLe);
  await marquerTraitee(supabase, userId, r.message_id);
  return { message: `Réponse envoyée à ${r.recipient_email}.` };
}

/** « Oui, elle est partie » : une réponse dont l'envoi n'a jamais été confirmé (plus de cinq minutes) est notée partie. */
export async function confirmerReponse(supabase: Client, userId: string, replyId: string, admin?: Client): Promise<{ error?: string; message?: string }> {
  if (!UUID_RE.test(replyId)) return { error: "Réponse introuvable." };
  const { data: r } = await supabase.from("quote_message_replies").select("id, message_id, status, sent_at, send_error").eq("id", replyId).maybeSingle();
  if (!r) return { error: "Réponse introuvable." };
  const etat = etatEnvoi(r);
  if (etat !== "non_confirme") return { error: etat === "en_cours" ? "L'envoi est encore en cours : attendez quelques minutes avant de confirmer." : "Cette réponse n'attend pas de confirmation : rechargez la page." };
  await (admin ?? createAdminClient()).from("quote_message_replies").update({ send_error: null }).eq("id", replyId).eq("sent_at", r.sent_at!);
  await marquerTraitee(supabase, userId, r.message_id);
  return { message: "Réponse notée comme partie." };
}

/** « Question traitée » : le patron a répondu autrement (téléphone, messagerie) ; la question quitte les choses à faire. */
export async function marquerTraitee(supabase: Client, userId: string, messageId: string): Promise<{ error?: string; quoteId?: string }> {
  if (!UUID_RE.test(messageId)) return { error: "Question introuvable." };
  const { data, error } = await supabase
    .from("quote_messages")
    .update({ handled_at: new Date().toISOString(), handled_by: userId })
    .eq("id", messageId)
    .is("handled_at", null)
    .select("quote_id");
  if (error) return { error: "Enregistrement impossible. Réessayez." };
  return { quoteId: data?.[0]?.quote_id };
}
