import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { longDate } from "@/lib/format";
import { isEmail, UUID_RE } from "@/lib/validation";
import { escapeHtml } from "@/lib/escape-html";
import { mailSettingsSummary, masquerAdresses, sendCompanyEmail } from "@/mail/send";
import { refusDesCrochets } from "@/offers/crochets";
import { COLONNES_D_ESSAI_DU_DEVIS, refusEssaiDuDevis } from "./garde-envoi";
import { signatureBlock } from "@/offers/emails";
import { ENVOI_EN_COURS, etatEnvoi } from "@/offers/texte-envoi";
import { refusDAnnulation } from "./refus-annulation";
import { createAdminClient } from "@/lib/supabase/admin";
import { phraseDuRefus } from "./refus-de-la-base";

// Répondre par e-mail à la question qu'un client a posée sur la page de son devis (troisième vague). Préparée par le patron,
// gardée dans quote_message_replies, puis envoyée seulement par son geste, par le chemin protégé des lettres et des
// relances : refus des crochets, réservation avant l'e-mail (deux appuis : un seul e-mail), « Envoi non confirmé » après
// une erreur incertaine. Un e-mail de plus chez un tiers : l'envoi est ÉTEINT tant que REPONSES_AUX_CLIENTS ne vaut pas
// « 1 » (accord du patron à demander) ; la réponse préparée est gardée.

type Client = SupabaseClient<Database>;
export type Transport = (companyId: string, email: { to: string; subject: string; text: string; html?: string }) => Promise<unknown>;

/**
 * Ce que l'envoi utilise, passé par les tests (jamais un vrai serveur) : le transport, l'interrupteur, la clé de service, et
 * la boîte d'envoi de l'entreprise (réglée ou non).
 */
export type Envoi = {
  envoyer?: Transport;
  ouvert?: boolean;
  /** Clé de service (la seule qui note une réponse partie) ; les tests en passent une fausse. */
  admin?: Client;
  boite?: (companyId: string) => Promise<unknown>;
};

export const REPONSES_ETEINTES =
  "La réponse par e-mail n'est pas encore ouverte : elle attend l'accord du patron. Votre réponse est gardée ; appelez le client ou répondez-lui depuis votre messagerie.";

/** L'envoi des réponses est-il ouvert ? (variable REPONSES_AUX_CLIENTS = « 1 », posée après l'accord du patron). */
export function reponsesOuvertes(env: Record<string, string | undefined> = process.env) {
  return env.REPONSES_AUX_CLIENTS === "1";
}

/**
 * Ce que le client reçoit, mot pour mot (accord du patron du 17.11.2026) : l'objet « Re : votre question sur le devis n° … »,
 * puis sa réponse, la question du client rappelée avec son jour, la signature de l'entreprise. Rien d'autre : aucun nom de
 * l'application, aucun lien (le client a déjà celui de son devis ; un nouveau lien n'apporterait rien et serait un lien de plus
 * à garder valable). La version HTML dit exactement la même chose, mise en forme.
 */
export function emailDeReponse(r: { number: string; question: string; poseeLe: string; reponse: string; signature: string }) {
  const reponse = r.reponse.replace(/\r\n?/g, "\n").trim();
  const question = r.question.replace(/\r\n?/g, "\n").trim();
  const signature = r.signature.replace(/\r\n?/g, "\n").trim();
  const jour = longDate(r.poseeLe) ?? "";
  const subject = `Re : votre question sur le devis n° ${r.number}`;
  const lignes = (t: string) => t.split("\n").map((l) => escapeHtml(l)).join("<br>");
  const paragraphes = (t: string) =>
    t
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean)
      .map((b) => `<p style="margin:0 0 16px">${lignes(b)}</p>`)
      .join("\n");
  const html = [
    '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(subject)}</title></head>`,
    '<body style="margin:0;padding:24px 16px;background:#ffffff;color:#1f2937;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55">',
    '<div style="max-width:600px">',
    paragraphes(reponse),
    `<p style="margin:0 0 4px;color:#5b6474">Votre question du ${escapeHtml(jour)} :</p>`,
    `<p style="margin:0 0 16px;padding:0 0 0 12px;border-left:3px solid #dfe3ec;color:#5b6474">« ${lignes(question)} »</p>`,
    `<p style="margin:0">${lignes(signature)}</p>`,
    "</div>",
    "</body></html>",
  ].join("\n");
  return { subject, text: `${reponse}\n\nVotre question du ${jour} :\n« ${question} »\n\n${signature}`, html };
}

/** La boîte d'envoi de l'entreprise n'est pas réglée : rien ne part, l'écran garde « Répondre par ma messagerie ». */
export function boiteNonReglee(entreprise: string) {
  return `Réglez la boîte d'envoi de ${entreprise} pour répondre depuis l'application. Votre réponse est gardée : en attendant, répondez par votre messagerie.`;
}

/** L'adresse du client refusée par le serveur d'envoi : rien n'est parti. */
export const ADRESSE_DU_CLIENT_REFUSEE = "La réponse n'est pas partie : l'adresse du client a été refusée par le serveur d'envoi. Corrigez-la, puis renvoyez.";

const NON_CONFIRME =
  "Envoi non confirmé : vérifiez la copie dans votre boîte, puis répondez « Oui, elle est partie », « Renvoyer » ou « Non, elle n'est pas partie ». Rien n'est reparti.";

/**
 * L'adresse du client, lue sur le devis (jamais sur la question, que n'importe qui peut écrire) : l'e-mail du client du
 * devis (corrigé le cas échéant), sinon l'adresse à laquelle le devis est parti.
 */
export function adresseDuClient(devis: { client_email: string | null; sent_to: string | null }): string | null {
  return [devis.client_email, devis.sent_to].find((e) => isEmail(e))?.trim() ?? null;
}

async function lireMessage(supabase: Client, messageId: string) {
  const { data } = await supabase
    .from("quote_messages")
    .select(`id, quote_id, kind, body, created_at, handled_at, quotes(company_id, number, sent_to, ${COLONNES_D_ESSAI_DU_DEVIS}, companies(*))`)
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
  const to = adresseDuClient(m.quotes);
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
 * La réponse préparée et ce qui part, relus et vérifiés avant tout envoi : la réponse elle-même, l'adresse du client, la
 * question, la boîte d'envoi de l'entreprise (sinon : refus clair), aucun crochet resté dans le texte.
 */
async function aEnvoyer(supabase: Client, replyId: string, boite: (companyId: string) => Promise<unknown>) {
  if (!UUID_RE.test(replyId)) return { error: "Réponse introuvable." } as const;
  const { data: r } = await supabase.from("quote_message_replies").select("id, message_id, body, recipient_email, status, sent_at, send_error").eq("id", replyId).maybeSingle();
  if (!r) return { error: "Réponse introuvable." } as const;
  const m = await lireMessage(supabase, r.message_id);
  if (!m?.quotes?.companies || !m.body) return { error: "Question introuvable." } as const;
  const entreprise = m.quotes.companies;
  if (!(await boite(m.quotes.company_id))) return { error: boiteNonReglee(entreprise.name) } as const;
  const signature = signatureBlock(entreprise);
  // Un devis d'essai : la réponse à son client ne part pas (la garde de l'envoi du devis, la même phrase).
  const essai = refusEssaiDuDevis(m.quotes, r.body);
  if (essai) return { error: essai } as const;
  const crochets = refusDesCrochets([r.body], signature);
  if (crochets) return { error: crochets } as const;
  const email = emailDeReponse({ number: m.quotes.number, question: m.body, poseeLe: m.created_at, reponse: r.body, signature });
  // L'adresse relue sur le devis au moment d'envoyer : un e-mail du client corrigé depuis la préparation est repris.
  return { r, companyId: m.quotes.company_id, email, adresse: adresseDuClient(m.quotes) };
}

/**
 * Pour l'aperçu de la réponse : à qui elle partira maintenant (l'adresse relue sur le devis), et celle notée à la
 * préparation quand elle a changé depuis (l'écran le dit : « L'e-mail du client a changé : la réponse partira à … »).
 */
export async function adresseDeLaReponse(supabase: Client, replyId: string): Promise<{ error: string } | { destinataire: string | null; preparee: string | null; changee: boolean }> {
  if (!UUID_RE.test(replyId)) return { error: "Réponse introuvable." };
  const { data: r } = await supabase.from("quote_message_replies").select("message_id, recipient_email, status").eq("id", replyId).maybeSingle();
  if (!r) return { error: "Réponse introuvable." };
  const m = await lireMessage(supabase, r.message_id);
  if (!m?.quotes) return { error: "Question introuvable." };
  // Une réponse partie garde l'adresse à laquelle elle est partie.
  const destinataire = r.status === "a_valider" ? adresseDuClient(m.quotes) : r.recipient_email;
  return { destinataire, preparee: r.recipient_email, changee: destinataire !== r.recipient_email };
}

/**
 * Le départ de l'e-mail, la réponse déjà réservée (marque « en cours » posée à `reserveLe`). Erreur incertaine : la marque
 * reste (« Envoi non confirmé »), rien ne repart tout seul. Erreur sûre : au premier envoi, la réservation est retirée (la
 * réponse reste à valider) ; au renvoi, le premier envoi reste à confirmer.
 */
async function partir(
  supabase: Client,
  serveur: Client,
  userId: string,
  envoyer: Transport,
  a: { r: { id: string; message_id: string; recipient_email: string | null }; companyId: string; email: { subject: string; text: string; html: string } },
  reserveLe: string,
  renvoi: boolean,
): Promise<{ error?: string; message?: string }> {
  const fin = renvoi ? " Le premier envoi reste à confirmer." : "";
  try {
    await envoyer(a.companyId, { to: a.r.recipient_email!, ...a.email });
  } catch (e) {
    const message = (e as Error).message;
    if ((e as { moment?: unknown }).moment === "incertain") {
      return { error: `Le serveur d'envoi a répondu une erreur après avoir peut-être reçu la réponse : vérifiez la copie dans votre boîte, puis répondez « Oui, elle est partie ». Rien n'est reparti. Réponse du serveur : ${masquerAdresses(message)}` };
    }
    if (!renvoi) await serveur.from("quote_message_replies").update({ status: "a_valider", sent_at: null, send_error: message }).eq("id", a.r.id).eq("sent_at", reserveLe);
    if ((e as { adresseRefusee?: unknown }).adresseRefusee === true) return { error: `${ADRESSE_DU_CLIENT_REFUSEE}${fin}` };
    return { error: `La réponse n'est pas partie : ${masquerAdresses(message)}${fin}` };
  }
  await serveur.from("quote_message_replies").update({ send_error: null }).eq("id", a.r.id).eq("sent_at", reserveLe);
  await marquerRepondue(supabase, userId, a.r.message_id);
  return { message: `Réponse ${renvoi ? "renvoyée" : "envoyée"} à ${a.r.recipient_email}.` };
}

/**
 * Envoie la réponse préparée, après le geste du patron et sa confirmation à l'écran. Éteint sans REPONSES_AUX_CLIENTS = « 1 ».
 * Réservée avant de partir (deux appuis : un seul e-mail). Puis la question est marquée traitée.
 */
export async function envoyerReponse(
  supabase: Client,
  userId: string,
  replyId: string,
  { envoyer = sendCompanyEmail as Transport, ouvert = reponsesOuvertes(), admin, boite = mailSettingsSummary }: Envoi = {},
): Promise<{ error?: string; message?: string }> {
  if (!ouvert) return { error: REPONSES_ETEINTES };
  // État, date et erreur d'envoi : écrits par le serveur seulement (la base refuse la session de l'équipe, 42501).
  const serveur = admin ?? createAdminClient();
  const a = await aEnvoyer(supabase, replyId, boite);
  if ("error" in a) return { error: a.error };
  const etat = etatEnvoi(a.r);
  if (etat) return { error: etat === "en_cours" ? "La réponse est déjà en cours d'envoi : rien n'est reparti." : NON_CONFIRME };
  if (a.r.status !== "a_valider") return { error: "La réponse à cette question est déjà partie." };
  // L'adresse du devis maintenant, pas celle notée à la préparation : elle est écrite avec la réservation.
  if (!isEmail(a.adresse)) return { error: "Aucune adresse e-mail pour ce client : appelez-le." };
  const changee = a.adresse !== a.r.recipient_email;

  const reserveLe = new Date().toISOString();
  const { data: reserve, error: reserveError } = await serveur
    .from("quote_message_replies")
    .update({ status: "envoye", sent_at: reserveLe, send_error: ENVOI_EN_COURS, recipient_email: a.adresse })
    .eq("id", replyId)
    .eq("status", "a_valider")
    .select("id");
  if (reserveError) return { error: "Enregistrement impossible : réessayez. Rien n'est parti." };
  if (!reserve?.length) return { error: "La réponse a changé entre-temps (un envoi est peut-être parti) : rechargez la page. Rien n'est parti." };
  const r = await partir(supabase, serveur, userId, envoyer, { ...a, r: { ...a.r, recipient_email: a.adresse } }, reserveLe, false);
  return changee && r.message ? { message: `${r.message} L'e-mail du client avait changé depuis la préparation : c'est la nouvelle adresse.` } : r;
}

/** La phrase de la confirmation de « Renvoyer » une réponse dont l'envoi n'est pas confirmé (celle des lettres). */
export function avertissementRenvoiReponse(destinataire: string | null) {
  return `Si la première réponse est arrivée, ${destinataire ?? "le client"} la recevra deux fois. Vérifiez d'abord la copie dans votre boîte d'envoi.`;
}

/**
 * « Renvoyer » : la même réponse repart, seulement si son envoi n'est pas confirmé (plus de cinq minutes), et un seul renvoi
 * à la fois (nouvelle date de réservation posée seulement si l'ancienne est encore là). Éteint comme l'envoi.
 */
export async function renvoyerReponse(
  supabase: Client,
  userId: string,
  replyId: string,
  { envoyer = sendCompanyEmail as Transport, ouvert = reponsesOuvertes(), admin, boite = mailSettingsSummary }: Envoi = {},
): Promise<{ error?: string; message?: string }> {
  if (!ouvert) return { error: REPONSES_ETEINTES };
  const serveur = admin ?? createAdminClient();
  const a = await aEnvoyer(supabase, replyId, boite);
  if ("error" in a) return { error: a.error };
  const etat = etatEnvoi(a.r);
  if (etat !== "non_confirme") {
    return { error: etat === "en_cours" ? "Un envoi de cette réponse est en cours : attendez quelques minutes avant de renvoyer. Rien n'est reparti." : "Cette réponse n'attend pas de confirmation : rechargez la page." };
  }
  if (!isEmail(a.r.recipient_email)) return { error: "Aucune adresse e-mail pour ce client : appelez-le." };
  const reserveLe = new Date().toISOString();
  const { data: renouvele } = await serveur
    .from("quote_message_replies")
    .update({ sent_at: reserveLe, send_error: ENVOI_EN_COURS })
    .eq("id", replyId)
    .eq("status", "envoye")
    .eq("sent_at", a.r.sent_at!)
    .select("id");
  if (!renouvele?.length) return { error: "L'envoi a changé entre-temps (un renvoi est peut-être parti) : rechargez la page. Rien n'est reparti." };
  return partir(supabase, serveur, userId, envoyer, a, reserveLe, true);
}

/** « Oui, elle est partie » : une réponse dont l'envoi n'a jamais été confirmé (plus de cinq minutes) est notée partie. */
export async function confirmerReponse(supabase: Client, userId: string, replyId: string, admin?: Client): Promise<{ error?: string; message?: string }> {
  if (!UUID_RE.test(replyId)) return { error: "Réponse introuvable." };
  const { data: r } = await supabase.from("quote_message_replies").select("id, message_id, status, sent_at, send_error").eq("id", replyId).maybeSingle();
  if (!r) return { error: "Réponse introuvable." };
  const etat = etatEnvoi(r);
  if (etat !== "non_confirme") return { error: etat === "en_cours" ? "L'envoi est encore en cours : attendez quelques minutes avant de confirmer." : "Cette réponse n'attend pas de confirmation : rechargez la page." };
  await (admin ?? createAdminClient()).from("quote_message_replies").update({ send_error: null }).eq("id", replyId).eq("sent_at", r.sent_at!);
  await marquerRepondue(supabase, userId, r.message_id);
  return { message: "Réponse notée comme partie." };
}

/**
 * « Non, elle n'est pas partie » : la réservation est retirée, la réponse redevient à valider (modifiable, à renvoyer) ; la
 * question reste à traiter. Seulement une réponse dont l'envoi n'est pas confirmé.
 */
export async function abandonnerReponse(supabase: Client, replyId: string, admin?: Client): Promise<{ error?: string; message?: string }> {
  if (!UUID_RE.test(replyId)) return { error: "Réponse introuvable." };
  const { data: r } = await supabase.from("quote_message_replies").select("id, status, sent_at, send_error").eq("id", replyId).maybeSingle();
  if (!r) return { error: "Réponse introuvable." };
  const etat = etatEnvoi(r);
  if (etat !== "non_confirme") return { error: etat === "en_cours" ? "L'envoi est encore en cours : attendez quelques minutes." : "Cette réponse n'attend pas de confirmation : rechargez la page." };
  const { data } = await (admin ?? createAdminClient())
    .from("quote_message_replies")
    .update({ status: "a_valider", sent_at: null, send_error: null })
    .eq("id", replyId)
    .eq("sent_at", r.sent_at!)
    .select("id");
  if (!data?.length) return { error: "L'envoi a changé entre-temps : rechargez la page." };
  return { message: "Noté : la réponse n'est pas partie. Vous pouvez la corriger ou l'envoyer à nouveau." };
}

/** Refus de « Annuler » sur une question à laquelle une réponse est partie (ou part) entre-temps. */
export const REPONSE_DEJA_PARTIE = "une réponse à cette question est déjà partie. Elle reste traitée.";

/** La base n'a pas encore rouvrir_question (entre deux étapes d'une mise en ligne) : rien n'est rouvert. */
export const REOUVERTURE_PAS_ENCORE = "la réouverture n'est pas encore possible pendant la mise à jour. La question reste traitée, réessayez dans un instant.";

/** La fonction appelée n'existe pas (encore) dans la base : PostgREST PGRST202, PostgreSQL 42883. */
function fonctionAbsente(error: { code?: string }) {
  return error.code === "PGRST202" || error.code === "42883";
}

/**
 * « Annuler » après « Question traitée » : la question redevient en attente (elle revient dans les choses à faire), seulement
 * si aucune réponse par e-mail n'est partie ni réservée, et si elle n'a pas été traitée de nouveau entre-temps. La base le
 * fait en une seule écriture (rouvrir_question, 20261117450000, session de l'équipe) ; ses refus sont écrits pour l'écran,
 * lus ici derrière « Annulation impossible : » (refusDAnnulation). Rend le devis, pour rafraîchir ses pages.
 */
export async function rouvrirQuestion(supabase: Client, messageId: string): Promise<{ error?: string; quoteId?: string }> {
  // Refus lus derrière « Annulation impossible : » (message de retour du kit) : minuscule, pas de deux-points dedans.
  if (!UUID_RE.test(messageId)) return { error: "question introuvable." };
  // La marque lue : la base ne rouvre que si elle n'a pas changé depuis.
  const { data: m } = await supabase.from("quote_messages").select("handled_at").eq("id", messageId).maybeSingle();
  if (!m) return { error: "question introuvable." };
  if (m.handled_at === null) return { error: "la question attend déjà sa réponse. Rechargez la page." };
  const { data, error } = await supabase.rpc("rouvrir_question", { p_message: messageId, p_marque: m.handled_at });
  if (error) {
    if (fonctionAbsente(error)) return { error: REOUVERTURE_PAS_ENCORE };
    // 55000 (réponse partie, déjà en attente, marque changée), P0002 (introuvable) : la phrase de la base, telle quelle.
    if ((error.code === "55000" || error.code === "P0002") && error.message) return { error: refusDAnnulation(error.message) };
    if (error.code === "42501") return { error: "seule l'équipe peut rouvrir une question." };
    return { error: "l'enregistrement n'a pas pu se faire. Réessayez." };
  }
  if (typeof data !== "string") return { error: "l'enregistrement n'a pas pu se faire. Réessayez." };
  return { quoteId: data };
}

/**
 * Une réponse est partie (envoyée, ou « Oui, elle est partie ») : la question est traitée, la marque TOUJOURS réécrite
 * (jamais « seulement si elle n'y est pas ») ; ainsi un « Annuler » de « Question traitée » qui se croise avec l'envoi voit
 * la marque changer et ne rouvre rien.
 */
export async function marquerRepondue(supabase: Client, userId: string, messageId: string) {
  await supabase.from("quote_messages").update({ handled_at: new Date().toISOString(), handled_by: userId }).eq("id", messageId);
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
