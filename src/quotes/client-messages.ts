import { revalidatePath } from "next/cache";
import { formatDateTime } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { isEmail } from "@/lib/validation";
import { mailSettingsSummary, sendCompanyEmail } from "@/mail/send";
import { alertTeam } from "@/push/send";
import { ACCEPT_LINK_INVALID, quoteByToken, replacedQuoteByToken, usableQuote, type TokenQuote } from "./accept";
import { adresseDesLiensSansDomaine, devisPermisIci } from "./adresse-des-devis";
import { MESSAGE_MAX, PHONE_MAX } from "./client-space-rules";
import { lienDuDevis } from "./lien-du-devis";
import { pourLeJournal } from "@/lib/journal";

// Messages du client depuis l'espace du devis (page publique) : une question, ou une demande de nouvelle version quand le
// lien ne vaut plus. Enregistrés avec la clé de service à partir du jeton seulement ; la base refuse plus de 5 messages
// par devis et par heure. L'entreprise est prévenue par e-mail et l'équipe par une alerte ; le devis passe en tête du
// plan du jour. Serveur seulement.

export type ClientMessageKind = "question" | "nouvelle_version";
type Result = { error?: string; message?: string };

/** Texte du client : retours à la ligne gardés, autres caractères de contrôle retirés, lignes vides regroupées. */
function cleanText(value: string) {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[^\P{Cc}\n\t]/gu, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Téléphone facultatif : chiffres, espaces, « + », points, tirets, barres obliques et parenthèses, 6 chiffres au moins. */
function cleanPhone(value: string): string | null | false {
  const phone = value.replace(/\s+/g, " ").trim();
  if (!phone) return null;
  if (phone.length > PHONE_MAX || !/^[+\d\s().\/-]+$/.test(phone) || (phone.match(/\d/g)?.length ?? 0) < 6) return false;
  return phone;
}

function companyName(quote: TokenQuote) {
  return quote.companies.legal_name ?? quote.companies.name;
}

/**
 * Enregistre le message du client et prévient l'entreprise. Une question vaut pour un devis encore lisible par ce lien
 * (ouvert, accepté ou échu) ; une demande de nouvelle version, pour un devis échu ou un lien qui ne vaut plus (devis
 * modifié depuis l'envoi, classé « Perdu », ou lien d'un envoi remplacé par un nouvel envoi).
 */
export async function sendClientMessage(token: string, kind: ClientMessageKind, input: { body: string; phone: string }): Promise<Result> {
  const current = await quoteByToken(token);
  const quote = current ?? (kind === "nouvelle_version" ? await replacedQuoteByToken(token) : null);
  // Sur l'adresse des devis d'une entreprise, seuls ses devis reçoivent un message (même règle que la page).
  if (!quote || !(await devisPermisIci(quote.company_id))) return { error: ACCEPT_LINK_INVALID };
  // Lien d'un envoi remplacé : le devis n'est jamais lisible par ce lien, même si le nouvel envoi est encore valable.
  const usable = current ? usableQuote(quote) : null;
  if (kind === "question" && !usable) return { error: ACCEPT_LINK_INVALID };
  if (kind === "nouvelle_version" && usable && !usable.expired) {
    return { error: usable.accepted ? "Ce devis est déjà accepté : posez votre question depuis cette page." : "Ce devis est encore valable : vous pouvez l'accepter ou poser une question depuis cette page." };
  }

  const body = cleanText(input.body);
  if (kind === "question" && body.length < 2) return { error: "Écrivez votre question." };
  if (body.length > MESSAGE_MAX) return { error: `Le message est trop long (${MESSAGE_MAX} caractères au maximum).` };
  const phone = cleanPhone(input.phone);
  if (phone === false) return { error: "Indiquez un numéro de téléphone valable, ou laissez le champ vide." };

  const admin = createAdminClient();
  const { data: saved, error } = await admin
    .from("quote_messages")
    .insert({ quote_id: quote.id, kind, body: body || null, phone, quote_version: quote.sent_version ?? quote.version })
    .select("created_at")
    .single();
  if (error?.message.includes("quote_messages_rate_limit")) {
    const call = quote.companies.phone?.trim();
    return {
      error: `Plusieurs messages ont déjà été envoyés pour ce devis dans l'heure : ${companyName(quote)} vous répondra.${call ? ` Pour une urgence, appelez le ${call}.` : ""}`,
    };
  }
  if (error || !saved) return { error: "Votre message n'a pas pu être envoyé : réessayez dans un instant." };

  await Promise.all([notifyCompany(quote, kind, body, phone, saved.created_at), alertTeamOf(quote, kind, body), markClientReplied(quote)]);
  revalidatePath(lienDuDevis(quote.id));
  // Toutes les pages de l'équipe (compteurs, accueil, Chantiers), relances retirées de « Vos lettres et offres ».
  revalidatePath("/", "layout");

  const name = companyName(quote);
  if (kind === "nouvelle_version") return { message: `Votre demande a été transmise à ${name}, qui reviendra vers vous avec une nouvelle version du devis.` };
  return { message: phone ? `Votre question a été transmise à ${name}, qui vous rappellera au ${phone}.` : `Votre question a été transmise à ${name}, qui vous répondra au plus vite.` };
}

/**
 * Le client a répondu : réponse datée (la première seulement), et relance « sans réponse » encore à valider retirée. La
 * prochaine relance n'est plus ramenée à aujourd'hui (lot 5, audit après) : le message se montre à part (« Une question de… »,
 * « Le client a posé une question le … : répondez-lui ») ; ramenée à aujourd'hui, elle faisait dire au même devis « pas de
 * réponse : à relancer ». Un échec est seulement journalisé : le message est déjà enregistré.
 */
async function markClientReplied(quote: TokenQuote) {
  try {
    const admin = createAdminClient();
    const results = await Promise.all([
      admin.from("quotes").update({ replied_at: new Date().toISOString() }).eq("id", quote.id).is("replied_at", null),
      admin.from("follow_ups").delete().eq("quote_id", quote.id).eq("status", "a_valider").eq("reason", "sans_reponse"),
    ]);
    const failed = results.find((r) => r.error);
    if (failed?.error) throw new Error(failed.error.message);
  } catch (e) {
    console.error(`Message du client sur le devis ${quote.id} : suivi non mis à jour`, (e as Error).message);
  }
}

function subjectOf(quote: TokenQuote, kind: ClientMessageKind) {
  return kind === "question" ? `Question sur le devis n° ${quote.number}` : `Nouvelle version demandée : devis n° ${quote.number}`;
}

/**
 * E-mail à la boîte d'envoi de l'entreprise, avec l'adresse du client en réponse : « Répondre » lui écrit directement.
 * Sans réglages d'envoi, le message se voit seulement dans l'application.
 */
async function notifyCompany(quote: TokenQuote, kind: ClientMessageKind, body: string, phone: string | null, at: string) {
  try {
    const mail = await mailSettingsSummary(quote.company_id);
    if (!mail) return;
    const client = quote.client_name?.trim() || quote.sent_to || "Le client";
    const replyTo = isEmail(quote.sent_to) ? quote.sent_to : undefined;
    const intro =
      kind === "question"
        ? `${client} pose une question sur le devis n° ${quote.number} (${quote.title}), le ${formatDateTime(at)} :`
        : `${client} demande une nouvelle version du devis n° ${quote.number} (${quote.title}), le ${formatDateTime(at)} : le lien reçu n'est plus valable.`;
    // Lien pour l'équipe : toujours une adresse de l'application, même quand le client écrit depuis l'adresse de son entreprise.
    // « Répondre » écrit au client, et sa messagerie recopie cet e-mail sous la réponse : le lien part donc sur l'adresse
    // neutre des liens (celle du site chez l'hébergeur), jamais sur une adresse au nom de l'application.
    const link = `${await adresseDesLiensSansDomaine()}${lienDuDevis(quote.id)}`;
    await sendCompanyEmail(quote.company_id, {
      to: mail.smtp_user,
      replyTo,
      subject: subjectOf(quote, kind).slice(0, 200),
      text:
        `Bonjour,\n\n${intro}\n\n` +
        (body ? `${body}\n\n` : "") +
        (phone ? `À rappeler au ${phone}.\n\n` : "") +
        (replyTo ? `Répondez à cet e-mail pour écrire au client (${replyTo}).\n\n` : "") +
        `Voir le devis : ${link}`,
    });
  } catch (e) {
    console.error(`Message du client sur le devis ${quote.id} : e-mail à l'entreprise impossible`, pourLeJournal(e));
  }
}

async function alertTeamOf(quote: TokenQuote, kind: ClientMessageKind, body: string) {
  const excerpt = body.replace(/\s+/g, " ");
  await alertTeam(createAdminClient(), {
    title: subjectOf(quote, kind).slice(0, 120),
    body: (excerpt ? (excerpt.length > 140 ? `${excerpt.slice(0, 139)}…` : excerpt) : quote.title).slice(0, 200),
    url: lienDuDevis(quote.id),
    tag: `devis-message-${quote.id}`,
  });
}
