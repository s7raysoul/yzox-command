import type { SupabaseClient } from "@supabase/supabase-js";
import { readQuoteDocument } from "@/app/api/devis/[quoteId]/load";
import type { Database, TablesUpdate } from "@/lib/database.types";
import { longDate, todayZurich } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { isEmail } from "@/lib/validation";
import { sendCompanyEmail } from "@/mail/send";
import { CLOSED_OUTCOMES } from "@/offers/outcomes";
import { adresseDuDevis, newAcceptToken, storeSentPdf } from "./accept";
import { hasLiveLink, type SentChannel } from "./channel";
import { COLONNES_D_ESSAI_DU_DEVIS, DEVIS_SIGNE_ENVOI, estSigne, refusAuDepart, refusDeLaBase, refusDuMessage, type PosteSansPrix } from "./garde-envoi";
import {
  abandonnerEnvoi,
  confirmerEnvoi,
  envoyerReserve,
  etatReservation,
  renvoyerEnvoi,
  SIGNE_PENDANT_L_ENVOI,
  type Depot,
  texteEnvoiEnSuspens,
  type GesteEnSuspens,
  type Reservation,
  type Transport,
} from "./envoi-reserve";
import { ACCEPT_LINK_MARKER } from "./email";
import { refusMontantPerime } from "./proposition-envoi";
import { phraseDuRefus } from "./refus-de-la-base";
import { quoteEmailHtml } from "./email-html";
import { buildQuotePdf } from "./pdf";
import { storeSentPresign } from "./presign";
import { storeAcceptToken } from "./signals";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { sansLeLien } from "./lien-reserve";
import { reservationDeLaLigne } from "./reservation-lue";
import { colonneAbsente, montantApresEnvoi, origineLue } from "./montant-final";
import { quoteNextAction } from "./prochaine-relance";
import { finDeValidite } from "./document";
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
  /** Le montant final du suivi, gardé s'il a été saisi à la main (montant-final.ts). */
  outcome_amount: number | null;
  client_email: string | null;
  sent_at: string | null;
  outcome: string | null;
  quoted_at: string | null;
};

/**
 * Raison qui empêche d'envoyer ce devis (par e-mail, par un lien ou remis en main propre), sinon null : devis signé (il ne
 * repart plus ; une copie se signe à nouveau), devis envoyé puis classé « Perdu » (le suivi resterait clos et le lien ne
 * s'ouvrirait pas). Lu par la page du devis ; les envois appellent refusAuDepart, qui y ajoute les prix manquants.
 */
export function linkSendLock(quote: { sent_at: string | null; outcome: string | null; accepted_at: string | null; signed_on_paper_on: string | null }): string | null {
  // Seulement l'état du devis (signé, perdu) : les postes (aucun, prix manquant) sont refusés à l'envoi, avec leurs issues.
  const unPosteChiffre = [{ designation: "-", quantity: 1, unit: null, unit_price: 1 }];
  return refusAuDepart({ ...quote, positions: unPosteChiffre })?.error ?? null;
}

/** Refus d'un lien ou d'une remise en main propre pendant qu'un e-mail de ce devis est en route ou attend sa confirmation. */
export const ENVOI_EN_SUSPENS = "Un envoi de ce devis par e-mail est en cours ou attend votre confirmation : répondez-y d'abord. Rien n'est parti.";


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
    /** Remis en main propre : la fin de validité imprimée sur le PDF remis (pas de lien), pour la même règle de relance. */
    validite?: string;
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
    // Le montant final suit le total de la version qui part, sauf s'il a été saisi à la main (différent du dernier envoi).
    const { data: dernier } = await admin
      .from("quote_envois")
      .select("total")
      .eq("quote_id", quote.id)
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    // L'origine du montant (saisi, envoi, d'avant), lue à part : sans la colonne (migration pas appliquée), l'ancienne règle.
    const { data: trace, error: traceIllisible } = await admin.from("quotes").select("outcome_amount_origine").eq("id", quote.id).maybeSingle();
    const origine = colonneAbsente(traceIllisible) ? undefined : origineLue(trace?.outcome_amount_origine);
    const m = montantApresEnvoi(quote.outcome_amount, origine, dernier ? dernier.total : quote.sent_at ? null : undefined, amount);
    Object.assign(update, { outcome: "devis", outcome_amount: m.montant, quoted_at: quote.quoted_at ?? now, outcome_updated_at: now });
    // L'origine n'est écrite que si la base a la colonne, et seulement quand le montant suit l'envoi (une saisie reste).
    if (m.origine === "envoi" || (m.origine === null && origine !== undefined)) Object.assign(update, { outcome_amount_origine: m.origine, outcome_amount_saisi_le: null });
  }
  const { error } = await admin.from("quotes").update(update).eq("id", quote.id);
  // Refus de la base (devis signé YZ010, poste sans prix YZ012) : sa phrase, sinon le message technique.
  if (error) return refusDeLaBase(error, "ce devis est signé.") ?? error.message;
  // Sans écraser une date déjà prévue : la condition est dans la requête, le devis lu pour l'envoi ne porte pas cette colonne.
  if (ongoing) {
    const nextAction = quoteNextAction(todayZurich(new Date(now)), sent.accept?.until ?? sent.validite ?? null);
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

/** Réservation lue en base (clé de service) : reservation-lue.ts décide ce que vaut chaque ligne. */
async function lireReservation(admin: SupabaseClient<Database>, quoteId: string): Promise<Reservation | null> {
  const { data } = await admin.from("quote_send_reservations").select("*").eq("quote_id", quoteId).maybeSingle();
  if (!data) return null;
  // Le message est gardé sans le lien du client (formes-base.md o) : le lien est refait depuis le jeton chiffré. Impossible à
  // refaire (clé changée) : le repère reste, et « Renvoyer » refuse de partir (envoi-reserve.ts, lienManquant).
  let lien: string | null = null;
  if (data.channel === "email" && data.token_encrypted) {
    try {
      const { data: q } = await admin.from("quotes").select("company_id").eq("id", quoteId).maybeSingle();
      if (q) lien = await adresseDuDevis(q.company_id, decryptSecret(data.token_encrypted));
    } catch (e) {
      console.error(`Devis ${quoteId} : lien du client impossible à refaire pour l'envoi réservé`, (e as Error).message);
    }
  }
  return reservationDeLaLigne(data, lien);
}

/** La base de l'envoi réservé (src/quotes/envoi-reserve.ts), avec la clé de service. */
export function depotDuDevis(admin: SupabaseClient<Database> = createAdminClient()): Depot {
  return {
    lire: (quoteId) => lireReservation(admin, quoteId),
    async reserver(quoteId, p) {
      const { data, error } = await admin.rpc("reserver_envoi_devis", {
        p_quote_id: quoteId,
        p_version: p.version,
        p_dated_at: p.datedAt,
        p_recipient: p.recipient,
        p_subject: p.subject,
        // Sans le lien du client : il n'est pas gardé en clair (formes-base.md o), lire le remet.
        p_text_body: sansLeLien(p.text, p.lien),
        p_html_body: sansLeLien(p.html, p.lien),
        p_accept_token_hash: p.acceptTokenHash,
        p_token_encrypted: p.tokenEncrypted,
        p_accept_until: p.acceptUntil,
        p_pdf: `\\x${p.pdf.toString("hex")}`,
        p_file_name: p.fileName,
        ...(p.presign
          ? { p_presign_png: `\\x${p.presign.png.toString("hex")}`, p_presign_name: p.presign.name, p_presign_role: p.presign.role ?? undefined, p_presign_at: p.presign.at }
          : {}),
      });
      if (error || !data) return { error: { code: error?.code, message: error?.message ?? "réservation refusée" } };
      return { reservedAt: data };
    },
    async liberer(quoteId, reservedAt) {
      const { data } = await admin.from("quote_send_reservations").delete().eq("quote_id", quoteId).eq("reserved_at", reservedAt).select("quote_id");
      return Boolean(data?.length);
    },
    async renouveler(quoteId, ancienne, nouvelle) {
      const { data } = await admin.from("quote_send_reservations").update({ reserved_at: nouvelle }).eq("quote_id", quoteId).eq("reserved_at", ancienne).select("quote_id");
      return Boolean(data?.length);
    },
    async noterEchec(quoteId, message) {
      await admin.from("quotes").update({ send_error: message }).eq("id", quoteId);
    },
    async enregistrer(quoteId, r, messageId) {
      const { data: quote } = await admin
        .from("quotes")
        .select("id, version, total, outcome_amount, client_email, sent_at, outcome, quoted_at, accepted_at, signed_on_paper_on")
        .eq("id", quoteId)
        .maybeSingle();
      if (!quote) return "devis introuvable";
      // Signé pendant l'envoi (en ligne, ou sur papier) : la base refuserait de noter l'envoi (devis verrouillé) à chaque
      // essai. Rien n'est noté, la réservation est libérée ; le devis signé fait foi.
      if (estSigne(quote)) {
        await admin.from("quote_send_reservations").delete().eq("quote_id", quoteId).eq("reserved_at", r.reservedAt);
        return SIGNE_PENDANT_L_ENVOI;
      }
      // PDF et jeton de cet envoi : la page du client sert ce PDF-là, les relances remettent ce lien. Ils ne font jamais
      // échouer l'enregistrement (journal seulement) : l'e-mail est déjà parti.
      await Promise.all([
        storeSentPdf(quoteId, r.acceptTokenHash, r.pdf, r.fileName),
        admin
          .from("quote_accept_tokens")
          .upsert({ quote_id: quoteId, accept_token_hash: r.acceptTokenHash, token_encrypted: r.tokenEncrypted, created_at: r.datedAt })
          .then(({ error }) => error && console.error(`Devis ${quoteId} : jeton du lien non gardé pour les relances`, error.message)),
      ]);
      await storeSentPresign(admin, quoteId, r.acceptTokenHash, r.presign);
      // La version partie est celle de la réservation (le devis ne peut pas changer tant qu'elle existe).
      const failed = await recordSent(
        { ...quote, version: r.version },
        { channel: "email", to: r.recipient, subject: r.subject, messageId, accept: { tokenHash: r.acceptTokenHash, until: r.acceptUntil } },
        r.datedAt,
      );
      if (failed) return failed;
      await Promise.all([
        admin.from("quote_send_reservations").delete().eq("quote_id", quoteId).eq("reserved_at", r.reservedAt),
        resolveQuoteSite(admin, quoteId),
      ]);
      return null;
    },
  };
}

/**
 * Envoie le devis enregistré en PDF au client, depuis l'adresse de l'entreprise (copie cachée à cette adresse), réservé avant
 * de partir (src/quotes/envoi-reserve.ts : un seul e-mail pour deux appuis, « Envoi non confirmé » après une erreur
 * incertaine). Refusé avant tout : devis signé, perdu, poste sans prix, crochet resté dans l'objet ou le message.
 * `presign` : le devis part signé d'avance (signature active de l'entreprise, sinon sans), et la signature est figée avec
 * le PDF envoyé pour la page du client. `envoyer` : le transport (les tests en passent un faux, jamais un envoi réel).
 */
export async function sendQuote(
  supabase: SupabaseClient<Database>,
  quoteId: string,
  input: { to: string; subject: string; body: string; version: number; presign?: boolean },
  { envoyer = sendCompanyEmail as Transport, depot = depotDuDevis() }: { envoyer?: Transport; depot?: Depot } = {},
): Promise<Result> {
  const to = input.to.trim();
  const subject = input.subject.trim();
  const body = input.body.trim();
  if (!isEmail(to)) return { error: "Indiquez une adresse de destinataire valide." };
  if (!subject) return { error: "Indiquez l'objet de l'e-mail." };
  if (subject.length > 200) return { error: "L'objet est trop long (200 caractères au maximum)." };
  if (!body) return { error: "Écrivez le message." };
  if (body.length > 10_000) return { error: "Le message est trop long (10 000 caractères au maximum)." };
  // Aucun passage à compléter « […] » dans ce qui part ; seul le repère du lien est remplacé par l'application.
  const crochets = refusDuMessage(subject, body);
  if (crochets) return { error: crochets };

  // Le PDF envoyé porte la date d'envoi, et la signature d'avance celle-ci comme date de signature.
  const now = new Date();
  const loaded = await readQuoteDocument(supabase, quoteId, { date: now, presign: input.presign ? "auto" : null });
  if ("error" in loaded) return { error: loaded.error };
  const { quote, doc, fileName, presign } = loaded;
  // Le client doit recevoir la version relue à l'écran, pas une version enregistrée depuis par un autre membre.
  if (quote.version !== input.version) return { error: QUOTE_SEND_CONFLICT };
  // Devis signé, classé « Perdu », ou poste sans prix (décisions du patron du 17.11.2026) : rien ne part.
  const refus = refusAuDepart(quote);
  if (refus) return refus;
  // Jamais un montant faux chez le client : la phrase proposée doit annoncer le TTC du devis tel qu'il part (B2).
  const perime = refusMontantPerime(body, doc.totals.gross);
  if (perime) return { error: perime };

  // Lien d'acceptation propre à cet envoi, à la place du repère du message proposé (l'utilisateur a pu le retirer).
  const accept = newAcceptToken();
  const url = await adresseDuDevis(quote.company_id, accept.token);
  const text = body.replaceAll(ACCEPT_LINK_MARKER, url);
  // Même message en HTML : le repère devient un encadré avec le montant, la validité et le bouton du lien.
  const html = quoteEmailHtml(body, {
    url,
    number: doc.number,
    // Le chantier tel que le client le lit : sans chantier indiqué, « Devis n° … » (jamais le client redit comme chantier).
    title: doc.chantier,
    gross: doc.totals.gross,
    validUntil: doc.validUntil,
    companyName: doc.companyName,
    options: doc.options.length,
  });
  let pdf: Buffer;
  try {
    pdf = await buildQuotePdf(doc);
  } catch (e) {
    return { error: `Le devis n'est pas parti : PDF impossible à créer (${(e as Error).message}).` };
  }

  return envoyerReserve(
    depot,
    envoyer,
    quote.id,
    quote.company_id,
    {
      version: quote.version,
      // Le jour imprimé sur le PDF et dans l'e-mail (readQuoteDocument avec `now`) : la date de l'envoi, une seule.
      datedAt: now.toISOString(),
      recipient: to,
      subject,
      text,
      html,
      lien: url,
      acceptTokenHash: accept.hash,
      tokenEncrypted: encryptSecret(accept.token),
      acceptUntil: doc.validUntilDay,
      pdf,
      fileName: fileName("pdf"),
      presign,
    },
    {
      signe: DEVIS_SIGNE_ENVOI,
      perdu: "Ce devis est classé « Perdu » dans le suivi : remettez-le à l'étape « Devis envoyé » avant de le renvoyer.",
      prix: "Un poste n'a pas de prix : donnez le prix, retirez le poste ou faites-en une option avant d'envoyer le devis. Rien n'est parti.",
    },
  );
}

/** « Oui, il est parti » (envoi non confirmé, src/quotes/envoi-reserve.ts). */
export function confirmQuoteSent(quoteId: string) {
  return confirmerEnvoi(depotDuDevis(), quoteId);
}

/** « Non, il n'est pas parti » : la réservation est retirée, le devis peut changer ou repartir. */
export function abandonQuoteSend(quoteId: string) {
  return abandonnerEnvoi(depotDuDevis(), quoteId);
}

/** « Renvoyer » : le même e-mail, même lien et même PDF, part à nouveau. */
export function resendQuote(quoteId: string, companyId: string) {
  return renvoyerEnvoi(depotDuDevis(), sendCompanyEmail as Transport, quoteId, companyId);
}

/** Ce que rend quoteSendPending : l'état, la voie, l'adresse (e-mail seulement) et ce qu'il faut dire et proposer. */
export type EnvoiEnSuspensLu = {
  etat: "en_cours" | "non_confirme";
  /** La voie de l'envoi en suspens : un e-mail, le lien à partager ou « Remis en main propre ». */
  canal: "email" | "lien" | "main_propre";
  /** L'adresse d'un e-mail réservé ; null pour un lien, une remise en main propre ou un e-mail lu incomplet. */
  recipient: string | null;
  reservedAt: string;
  phrase: string;
  gestes: GesteEnSuspens[];
};

/** Envoi en suspens de ce devis (« en_cours », « non_confirme »), par quelle voie ; null sans réservation. */
export async function quoteSendPending(quoteId: string): Promise<EnvoiEnSuspensLu | null> {
  const r = await lireReservation(createAdminClient(), quoteId);
  const etat = etatReservation(r);
  if (!r || !etat) return null;
  const canal = r.canal ?? "email";
  const recipient = canal === "email" && !r.incomplet && r.recipient ? r.recipient : null;
  return { etat, canal, recipient, reservedAt: r.reservedAt, ...texteEnvoiEnSuspens({ etat, canal, recipient, incomplet: r.incomplet }) };
}

/**
 * Le verrou que prennent le lien à partager et « Remis en main propre » le temps d'écrire leur envoi : la même réservation
 * que l'e-mail (formes-base.md q), donc les mêmes refus sous le verrou du devis. Tant que la base n'accepte pas encore
 * `p_channel` (migration pas appliquée), l'envoi s'écrit comme avant, sans verrou, et c'est journalisé.
 */
async function prendreLeVerrou(
  admin: SupabaseClient<Database>,
  quoteId: string,
  version: number,
  canal: "lien" | "main_propre",
): Promise<{ reservedAt: string | null } | { error: string }> {
  const { data, error } = await admin.rpc("reserver_envoi_devis", { p_quote_id: quoteId, p_version: version, p_channel: canal } as never);
  if (!error && data) return { reservedAt: data as unknown as string };
  if (error && (error.code === "PGRST202" || error.code === "42883")) {
    console.error(`Devis ${quoteId} : verrou d'envoi (${canal}) pas encore en base, envoi écrit sans verrou`);
    return { reservedAt: null };
  }
  return { error: phraseDuRefus(error, { YZ013: ENVOI_EN_SUSPENS, YZ014: QUOTE_SEND_CONFLICT, YZ010: DEVIS_SIGNE_ENVOI }) ?? "Enregistrement impossible : réessayez. Rien n'est parti." };
}

async function rendreLeVerrou(admin: SupabaseClient<Database>, quoteId: string, reservedAt: string | null) {
  if (reservedAt) await admin.from("quote_send_reservations").delete().eq("quote_id", quoteId).eq("reserved_at", reservedAt);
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
  const refus = refusAuDepart(quote);
  if (refus) return refus;
  // Un e-mail de ce devis est en route ou attend sa confirmation : un nouveau lien remplacerait le sien.
  if (await lireReservation(createAdminClient(), quote.id)) return { error: ENVOI_EN_SUSPENS };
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
  // Le même verrou que l'e-mail, le temps d'écrire : un e-mail réservé entre-temps ne remplace pas ce lien en silence.
  const verrou = await prendreLeVerrou(createAdminClient(), quote.id, quote.version, "lien");
  if ("error" in verrou) return { error: verrou.error };
  const failed = await recordSent(
    quote,
    { channel: "lien", to, subject: null, messageId: null, accept: { tokenHash: accept.hash, until: doc.validUntilDay } },
    now.toISOString(),
  );
  if (failed) {
    await rendreLeVerrou(createAdminClient(), quote.id, verrou.reservedAt);
    return { error: `Lien impossible à créer : ${failed}` };
  }

  const admin = createAdminClient();
  await Promise.all([storeSentPdf(quote.id, accept.hash, pdf, fileName("pdf")), storeAcceptToken(quote.id, accept.token, accept.hash)]);
  await Promise.all([storeSentPresign(admin, quote.id, accept.hash, presign), resolveQuoteSite(admin, quote.id)]);
  await rendreLeVerrou(admin, quote.id, verrou.reservedAt);
  return { url: await adresseDuDevis(quote.company_id, accept.token), message: `Le devis est dans le suivi : à signer jusqu'au ${longDate(doc.validUntilDay)}.` };
}

/**
 * Devis remis en main propre (sur papier ou en PDF) : il entre dans le suivi comme s'il avait été envoyé, sans lien pour le
 * signer en ligne. Les trois manières restent ouvertes à toute entreprise, e-mail réglé ou non (maquette validée par le
 * patron) ; une version déjà partie par e-mail puis corrigée peut aussi être remise en main propre : chaque envoi reste
 * dans le journal (quote_envois). Refusé seulement pour une version déjà notée envoyée.
 */
export async function markQuoteSent(supabase: SupabaseClient<Database>, quoteId: string, version: number): Promise<Result> {
  const { data: quote } = await supabase
    .from("quotes")
    // Les colonnes de la garde d'essai (COLONNES_D_ESSAI_DU_DEVIS), relues pour refusAuDepart.
    .select(`id, company_id, status, version, total, outcome_amount, ${COLONNES_D_ESSAI_DU_DEVIS}, sent_at, sent_version, sent_channel, outcome, quoted_at, accepted_at, signed_on_paper_on, validity_days, companies(quote_validity_days)`)
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote || quote.status !== "done") return { error: "Devis introuvable." };
  if (quote.version !== version) return { error: "Le devis a été modifié entre-temps : rechargez la page." };
  if (quote.sent_at && quote.sent_version === quote.version) return { error: "Ce devis est déjà enregistré comme envoyé." };
  // La fin de validité que le PDF remis imprime (daté du jour de la remise) : la relance suit la même règle qu'un e-mail.
  const remiseLe = new Date().toISOString();
  const validite = quote.companies ? finDeValidite(remiseLe, quote.validity_days, quote.companies.quote_validity_days) : undefined;
  const refus = refusAuDepart(quote);
  if (refus) return refus;
  if (await lireReservation(createAdminClient(), quote.id)) return { error: ENVOI_EN_SUSPENS };

  const verrou = await prendreLeVerrou(createAdminClient(), quote.id, quote.version, "main_propre");
  if ("error" in verrou) return { error: verrou.error };
  const failed = await recordSent(quote, { channel: "main_propre", to: quote.client_email, subject: null, messageId: null, validite }, remiseLe);
  await rendreLeVerrou(createAdminClient(), quote.id, verrou.reservedAt);
  if (failed) return { error: `Enregistrement impossible : ${failed}` };
  // Lieu des travaux pour la fiche et le chantier signé ; sans effet s'il est déjà connu, sans jamais faire échouer.
  await resolveQuoteSite(createAdminClient(), quote.id);
  return { message: "Devis noté comme remis en main propre." };
}
