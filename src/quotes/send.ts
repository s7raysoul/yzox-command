import type { SupabaseClient } from "@supabase/supabase-js";
import { readQuoteDocument } from "@/app/api/devis/[quoteId]/load";
import { addDays } from "@/documents/status";
import type { Database, TablesUpdate } from "@/lib/database.types";
import { longDate, todayZurich } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { isEmail } from "@/lib/validation";
import { mailSettingsSummary, sendCompanyEmail } from "@/mail/send";
import { CLOSED_OUTCOMES } from "@/offers/outcomes";
import { acceptUrl, newAcceptToken, storeSentPdf } from "./accept";
import { isAcceptedVersion } from "./amounts";
import { hasLiveLink, type SentChannel } from "./channel";
import { refusPrixManquant, type PosteSansPrix } from "./garde-envoi";
import { ACCEPT_LINK_MARKER } from "./email";
import { quoteEmailHtml } from "./email-html";
import { buildQuotePdf } from "./pdf";
import { storeSentPresign } from "./presign";
import { storeAcceptToken } from "./signals";
import { resolveQuoteSite } from "./site";

// Envoi d'un devis sur plans au client, par e-mail, par un lien de signature que le patron partage lui-même, ou remis en
// main propre. Le devis est lu avec la session de l'utilisateur (RLS de l'équipe) ; l'envoi est écrit avec la clé de service,
// car l'équipe n'a pas le droit de modifier les colonnes d'envoi (canal compris).
// Serveur seulement (rendu PDF) : ni composant client, ni tâche de fond.

/** `written` : l'échec a quand même été enregistré sur le devis (erreur d'envoi), la page est à rafraîchir. */
type Result = { error?: string; message?: string; written?: boolean; postesSansPrix?: PosteSansPrix[] };

export const QUOTE_SEND_CONFLICT = "Le devis a été modifié entre-temps : rechargez la page avant de l'envoyer.";

/** Refus d'un nouveau lien sans confirmation (shareQuote) : un lien encore valable a déjà été donné au client. */
export const QUOTE_LINK_EXISTS = "Un lien de signature est déjà valable pour ce devis.";

type SentQuote = {
  id: string;
  version: number;
  total: number | null;
  client_email: string | null;
  sent_at: string | null;
  outcome: string | null;
  quoted_at: string | null;
};

/**
 * Raison qui empêche d'envoyer ce devis avec un nouveau lien (par e-mail ou par un lien partagé), sinon null. Version
 * acceptée : le nouveau jeton couperait le lien où le client retrouve son acceptation, et le PDF qu'il a signé (empreinte de
 * la preuve) serait remplacé. Devis envoyé puis classé « Perdu » : le suivi resterait clos et le lien ne s'ouvrirait pas.
 */
export function linkSendLock(quote: {
  version: number;
  sent_at: string | null;
  outcome: string | null;
  accepted_at: string | null;
  accepted_version: number | null;
}): string | null {
  if (isAcceptedVersion(quote)) return "Ce devis est déjà accepté par le client : il retrouve son acceptation par le lien qu'il a reçu.";
  if (quote.sent_at && quote.outcome === "perdu") {
    return "Ce devis est classé « Perdu » dans le suivi : remettez-le à l'étape « Devis envoyé » avant de le renvoyer.";
  }
  return null;
}

/** Jours avant la prochaine action d'un devis envoyé sans fin de validité connue. */
const QUOTE_NEXT_ACTION_DAYS = 5;

/**
 * Prochaine action après l'envoi d'un devis : deux jours avant la fin de validité, pour relancer pendant qu'il peut encore
 * être accepté (jamais avant demain) ; sans validité connue, dans QUOTE_NEXT_ACTION_DAYS jours.
 */
function quoteNextAction(today: string, acceptUntil: string | null) {
  if (!acceptUntil) return addDays(today, QUOTE_NEXT_ACTION_DAYS);
  const tomorrow = addDays(today, 1);
  const before = addDays(acceptUntil, -2);
  return before > tomorrow ? before : tomorrow;
}

/**
 * Enregistre un envoi réussi : colonnes d'envoi et canal, puis le suivi passe à « Devis envoyé » avec le total HT envoyé
 * (sauf si le suivi est clos : gagné ou perdu). Un renvoi ouvre un nouveau cycle de relances : celles du devis sont supprimées.
 * Un envoi par e-mail ou par un lien enregistre l'empreinte de son jeton d'acceptation et la fin de validité imprimée sur le
 * PDF : le lien d'un envoi précédent n'est plus valable, mais son empreinte reste dans l'historique des envois (la page de ce
 * lien garde l'entreprise et « Demander une nouvelle version »). Il marque aussi le début du suivi des consultations.
 * Un suivi ouvert reçoit sa prochaine action (quoteNextAction) s'il n'en a pas déjà une.
 */
async function recordSent(
  quote: SentQuote,
  sent: {
    channel: SentChannel;
    to: string | null;
    subject: string | null;
    messageId: string | null;
    accept?: { tokenHash: string; until: string };
  },
  now: string,
) {
  const admin = createAdminClient();
  const amount = quote.total === null ? null : Number(quote.total);
  const update: TablesUpdate<"quotes"> = {
    sent_at: now,
    sent_version: quote.version,
    sent_channel: sent.channel,
    sent_to: sent.to,
    sent_subject: sent.subject,
    sent_message_id: sent.messageId,
    send_error: null,
    ...(sent.accept ? { accept_token_hash: sent.accept.tokenHash, accept_until: sent.accept.until } : {}),
  };
  // Un devis jamais envoyé ouvre son suivi, même classé « perdu » par « Ne pas l'envoyer » (plan du jour) : il part quand même.
  const ongoing = !quote.sent_at || !quote.outcome || !CLOSED_OUTCOMES.includes(quote.outcome);
  if (ongoing) {
    Object.assign(update, { outcome: "devis", outcome_amount: amount, quoted_at: quote.quoted_at ?? now, outcome_updated_at: now });
  }
  const { error } = await admin.from("quotes").update(update).eq("id", quote.id);
  if (error) return error.message;
  // Sans écraser une date déjà prévue : la condition est dans la requête, le devis lu pour l'envoi ne porte pas cette colonne.
  if (ongoing) {
    const nextAction = quoteNextAction(todayZurich(new Date(now)), sent.accept?.until ?? null);
    await admin.from("quotes").update({ next_action_on: nextAction }).eq("id", quote.id).is("next_action_on", null);
  }
  // Adresse saisie au premier envoi : elle devient l'e-mail du client, sans écraser une adresse enregistrée entre-temps.
  if (!quote.client_email && sent.to) {
    await admin.from("quotes").update({ client_email: sent.to }).eq("id", quote.id).is("client_email", null);
  }
  if (sent.accept) {
    const [{ error: history }] = await Promise.all([
      admin.from("quote_sent_tokens").insert({ accept_token_hash: sent.accept.tokenHash, quote_id: quote.id, created_at: now }),
      // Premier envoi suivi : avant lui, un devis à zéro consultation a pu être ouvert sans être compté.
      admin.from("quotes").update({ views_tracked_since: now }).eq("id", quote.id).is("views_tracked_since", null),
    ]);
    if (history) console.error(`Devis ${quote.id} : jeton de l'envoi non gardé dans l'historique`, history.message);
  }
  if (quote.sent_at) await admin.from("follow_ups").delete().eq("quote_id", quote.id);
  return null;
}

/**
 * Envoie le devis enregistré en PDF au client, depuis l'adresse de l'entreprise (copie cachée à cette adresse).
 * `presign` : le devis part signé d'avance (signature active de l'entreprise, sinon sans), et la signature est figée avec
 * le PDF envoyé pour la page du client.
 */
export async function sendQuote(
  supabase: SupabaseClient<Database>,
  quoteId: string,
  input: { to: string; subject: string; body: string; version: number; presign?: boolean },
): Promise<Result> {
  const to = input.to.trim();
  const subject = input.subject.trim();
  const body = input.body.trim();
  if (!isEmail(to)) return { error: "Indiquez une adresse de destinataire valide." };
  if (!subject) return { error: "Indiquez l'objet de l'e-mail." };
  if (subject.length > 200) return { error: "L'objet est trop long (200 caractères au maximum)." };
  if (!body) return { error: "Écrivez le message." };
  if (body.length > 10_000) return { error: "Le message est trop long (10 000 caractères au maximum)." };

  // Le PDF envoyé porte la date d'envoi, et la signature d'avance celle-ci comme date de signature.
  const now = new Date();
  const loaded = await readQuoteDocument(supabase, quoteId, { date: now, presign: input.presign ? "auto" : null });
  if ("error" in loaded) return { error: loaded.error };
  const { quote, doc, fileName, presign } = loaded;
  // Le client doit recevoir la version relue à l'écran, pas une version enregistrée depuis par un autre membre.
  if (quote.version !== input.version) return { error: QUOTE_SEND_CONFLICT };
  const lock = linkSendLock(quote);
  if (lock) return { error: lock };
  // Un poste sans prix : rien ne part (décision du patron du 17.11.2026), le refus nomme le poste.
  const sansPrix = refusPrixManquant(quote.positions);
  if (sansPrix) return sansPrix;

  // Lien d'acceptation propre à cet envoi, à la place du repère du message proposé (l'utilisateur a pu le retirer).
  const accept = newAcceptToken();
  const url = await acceptUrl(accept.token);
  const text = body.replaceAll(ACCEPT_LINK_MARKER, url);
  // Même message en HTML : le repère devient un encadré avec le montant, la validité et le bouton du lien.
  const html = quoteEmailHtml(body, {
    url,
    number: doc.number,
    title: doc.title,
    gross: doc.totals.gross,
    validUntil: doc.validUntil,
    companyName: doc.companyName,
    options: doc.options.length,
  });

  let messageId: string;
  let pdf: Buffer;
  try {
    pdf = await buildQuotePdf(doc);
    messageId = await sendCompanyEmail(quote.company_id, {
      to,
      subject,
      text,
      html,
      attachments: [{ filename: fileName("pdf"), content: pdf, contentType: "application/pdf" }],
    });
  } catch (e) {
    const message = (e as Error).message;
    await createAdminClient().from("quotes").update({ send_error: message }).eq("id", quote.id);
    if ((e as { adresseRefusee?: unknown }).adresseRefusee === true) return { error: `${message} Corrigez l'adresse du destinataire.`, written: true };
    return { error: `Envoi impossible : ${message}`, written: true };
  }

  const admin = createAdminClient();
  await Promise.all([storeSentPdf(quote.id, accept.hash, pdf, fileName("pdf")), storeAcceptToken(quote.id, accept.token, accept.hash)]);
  // Sur la ligne du PDF envoyé (une par devis), une fois écrite ; même sans signature, pour effacer celle d'un envoi précédent.
  // Signature figée et lieu des travaux ne font jamais échouer l'envoi : il est déjà parti.
  await storeSentPresign(admin, quote.id, accept.hash, presign);
  const [failed] = await Promise.all([
    recordSent(quote, { channel: "email", to, subject, messageId, accept: { tokenHash: accept.hash, until: doc.validUntilDay } }, now.toISOString()),
    resolveQuoteSite(admin, quote.id),
  ]);
  if (failed) return { error: `Le devis est parti à ${to}, mais l'envoi n'a pas pu être enregistré : ${failed}` };
  return { message: `Devis envoyé à ${to}.` };
}

/**
 * Comme sendQuote, sans e-mail : le patron partage lui-même le lien de signature (WhatsApp, SMS, e-mail depuis son téléphone).
 * Jeton, PDF figé, signature d'avance, suivi (« Devis envoyé »), lieu ; renvoie le lien. Le nouveau jeton remplace celui d'un
 * envoi précédent : le lien d'un e-mail ou d'un message déjà parti ne permet plus de signer. D'où le refus pour une version
 * acceptée ou un devis classé « Perdu » (linkSendLock, comme sendQuote), et, sans `replace` (confirmation de la fenêtre), pour
 * un devis dont le lien est encore valable (`linkExists` : donné depuis un autre appareil, par un autre membre, ou non relu
 * par la fenêtre). `sent_to` reçoit l'e-mail du client s'il est valable : relances avec le lien et confirmation après la signature.
 */
export async function shareQuote(
  supabase: SupabaseClient<Database>,
  quoteId: string,
  input: { version: number; presign?: boolean; replace?: boolean },
): Promise<Result & { url?: string; linkExists?: boolean }> {
  // Le PDF figé porte la date du partage, et la signature d'avance celle-ci comme date de signature.
  const now = new Date();
  const loaded = await readQuoteDocument(supabase, quoteId, { date: now, presign: input.presign ? "auto" : null });
  if ("error" in loaded) return { error: loaded.error };
  const { quote, doc, fileName, presign } = loaded;
  if (quote.version !== input.version) return { error: QUOTE_SEND_CONFLICT };
  const lock = linkSendLock(quote);
  if (lock) return { error: lock };
  const sansPrix = refusPrixManquant(quote.positions);
  if (sansPrix) return sansPrix;
  if (!input.replace && hasLiveLink(quote, todayZurich(now))) return { error: QUOTE_LINK_EXISTS, linkExists: true };

  const accept = newAcceptToken();
  let pdf: Buffer;
  try {
    pdf = await buildQuotePdf(doc);
  } catch (e) {
    return { error: `Lien impossible à créer : ${(e as Error).message}` };
  }
  // Rien n'est encore parti : l'envoi est enregistré d'abord, et un échec laisse le lien précédent intact.
  const to = isEmail(quote.client_email) ? quote.client_email : null;
  const failed = await recordSent(
    quote,
    { channel: "lien", to, subject: null, messageId: null, accept: { tokenHash: accept.hash, until: doc.validUntilDay } },
    now.toISOString(),
  );
  if (failed) return { error: `Lien impossible à créer : ${failed}` };

  const admin = createAdminClient();
  await Promise.all([storeSentPdf(quote.id, accept.hash, pdf, fileName("pdf")), storeAcceptToken(quote.id, accept.token, accept.hash)]);
  await Promise.all([storeSentPresign(admin, quote.id, accept.hash, presign), resolveQuoteSite(admin, quote.id)]);
  return { url: await acceptUrl(accept.token), message: `Le devis est dans le suivi : à signer jusqu'au ${longDate(doc.validUntilDay)}.` };
}

/**
 * Devis remis en main propre (sur papier ou en PDF, entreprise sans réglages d'envoi) : il entre dans le suivi comme s'il
 * avait été envoyé, sans lien pour le signer en ligne. Refusé pour un devis parti par e-mail (la trace de l'envoi serait
 * perdue) ou déjà noté envoyé dans cette version.
 */
export async function markQuoteSent(supabase: SupabaseClient<Database>, quoteId: string, version: number): Promise<Result> {
  const { data: quote } = await supabase
    .from("quotes")
    .select("id, company_id, status, version, total, positions, client_email, sent_at, sent_version, sent_channel, outcome, quoted_at")
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote || quote.status !== "done") return { error: "Devis introuvable." };
  if (quote.version !== version) return { error: "Le devis a été modifié entre-temps : rechargez la page." };
  if (quote.sent_channel === "email") return { error: "Ce devis a été envoyé par e-mail depuis l'application : il ne peut pas être noté comme remis en main propre." };
  if (quote.sent_at && quote.sent_version === quote.version) return { error: "Ce devis est déjà enregistré comme envoyé." };
  const sansPrix = refusPrixManquant(quote.positions);
  if (sansPrix) return sansPrix;
  if (await mailSettingsSummary(quote.company_id)) {
    return { error: "L'envoi d'e-mails est configuré pour cette entreprise : envoyez le devis depuis l'application." };
  }

  const failed = await recordSent(quote, { channel: "main_propre", to: quote.client_email, subject: null, messageId: null }, new Date().toISOString());
  if (failed) return { error: `Enregistrement impossible : ${failed}` };
  // Lieu des travaux pour la fiche et le chantier signé ; sans effet s'il est déjà connu, sans jamais faire échouer.
  await resolveQuoteSite(createAdminClient(), quote.id);
  return { message: "Devis noté comme remis en main propre." };
}
