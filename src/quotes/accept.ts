import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { formatAmount } from "@/estimates/numbers";
import { formatDate, formatDateTime, todayZurich } from "@/lib/format";
import { siteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { mailSettingsSummary, sendCompanyEmail } from "@/mail/send";
import { nextQuoteMilestones } from "@/offers/outcomes";
import { loadLogo, type Logo } from "./logo";
import { quoteTotals, type QuotePosition } from "./positions";

// Acceptation d'un devis en ligne par le client, depuis le lien personnel de l'e-mail d'envoi. Le lien porte un jeton
// aléatoire dont seule l'empreinte est enregistrée ; il ne vaut que pour la version envoyée, jusqu'à la fin de sa validité,
// et plus du tout si l'équipe a classé le devis « Perdu ». Pages publiques : tout est lu et écrit avec la clé de service,
// à partir de l'empreinte du jeton seulement (aucun autre devis n'est accessible). Serveur seulement.

/** Message unique pour un jeton inconnu, un devis supprimé, modifié depuis l'envoi ou perdu : rien ne permet de les distinguer. */
export const ACCEPT_LINK_INVALID = "Ce lien n'est plus valable : contactez l'entreprise qui vous a envoyé le devis.";

// 32 octets en base64url, sans remplissage.
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export const ACCEPTED_NAME_MIN = 2;
export const ACCEPTED_NAME_MAX = 120;

export function hashAcceptToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Nouveau jeton d'acceptation (un par envoi) et son empreinte, seule enregistrée sur le devis. */
export function newAcceptToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashAcceptToken(token) };
}

/** Lien d'acceptation : APP_URL en production, l'adresse de la requête en local (à défaut http://localhost:3000). */
export async function acceptUrl(token: string) {
  return `${(await siteUrl()) || "http://localhost:3000"}/devis/accepter/${token}`;
}

/**
 * Garde le PDF envoyé avec ce jeton : la page du client sert ce document-là, même si les réglages de l'entreprise changent
 * ensuite. Un échec n'annule pas l'envoi déjà parti : la page n'offre alors simplement pas le téléchargement.
 */
export async function storeSentPdf(quoteId: string, tokenHash: string, pdf: Buffer, fileName: string) {
  const { error } = await createAdminClient()
    .from("quote_sent_pdfs")
    .upsert({ quote_id: quoteId, accept_token_hash: tokenHash, file_name: fileName.slice(0, 300), pdf: `\\x${pdf.toString("hex")}`, created_at: new Date().toISOString() });
  if (error) console.error(`Devis ${quoteId} : PDF envoyé non enregistré`, error.message);
}

const QUOTE_COLUMNS =
  "id, company_id, status, number, title, version, sent_version, sent_message_id, positions, outcome, replied_at, quoted_at, accept_until, accepted_at, accepted_name, accepted_version, accepted_title, accepted_gross, companies(name, legal_name, logo_path)";

/** Lendemain du dernier jour de validité (AAAA-MM-JJ), pour « n'est plus valable depuis le … ». */
function dayAfter(day: string) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/**
 * Devis désigné par le jeton, s'il est encore valable (envoyé par e-mail, non modifié depuis l'envoi, pas classé « Perdu ») ;
 * `expired` : la date de validité imprimée sur le devis est passée, il ne peut plus être accepté.
 */
async function readByToken(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const { data: quote } = await createAdminClient().from("quotes").select(QUOTE_COLUMNS).eq("accept_token_hash", hashAcceptToken(token)).maybeSingle();
  if (!quote?.companies || quote.status !== "done" || quote.sent_message_id === null || quote.sent_version === null) return null;
  // Devis accepté dans la version envoyée, même s'il a été modifié depuis : le client retrouve son acceptation.
  const accepted = quote.accepted_at !== null && quote.accepted_version === quote.sent_version;
  if (!accepted && (quote.version !== quote.sent_version || quote.outcome === "perdu" || !quote.accept_until)) return null;
  const expired = !accepted && quote.accept_until !== null && quote.accept_until < todayZurich();
  return { quote, company: quote.companies, accepted, expired };
}

export type AcceptView =
  | { state: "invalid" }
  | {
      state: "open" | "accepted" | "expired";
      companyName: string;
      logo: Logo | null;
      number: string;
      title: string;
      gross: number;
      /** Dernier jour de validité (AAAA-MM-JJ), sauf pour un devis accepté. */
      validUntil: string | null;
      acceptedAt: string | null;
      /** PDF téléchargeable : celui envoyé avec ce lien, s'il a été gardé. */
      pdf: boolean;
    };

/**
 * Ce que la page publique affiche pour ce jeton. Un devis accepté montre le titre et le total acceptés, pas ceux d'une
 * version modifiée depuis.
 */
export async function acceptView(token: string): Promise<AcceptView> {
  const found = await readByToken(token);
  if (!found) return { state: "invalid" };
  const { quote, company, accepted, expired } = found;
  const admin = createAdminClient();
  const positions = (Array.isArray(quote.positions) ? quote.positions : []) as unknown as QuotePosition[];
  const [logo, { count }] = await Promise.all([
    loadLogo(admin, company.logo_path),
    admin.from("quote_sent_pdfs").select("quote_id", { count: "exact", head: true }).eq("quote_id", quote.id).eq("accept_token_hash", hashAcceptToken(token)),
  ]);
  return {
    state: accepted ? "accepted" : expired ? "expired" : "open",
    companyName: company.legal_name ?? company.name,
    logo,
    number: quote.number,
    title: accepted ? (quote.accepted_title ?? quote.title) : quote.title,
    gross: accepted && quote.accepted_gross !== null ? Number(quote.accepted_gross) : quoteTotals(positions).gross,
    validUntil: accepted ? null : quote.accept_until,
    acceptedAt: accepted ? quote.accepted_at : null,
    pdf: Boolean(count),
  };
}

/** PDF envoyé avec ce jeton (devis encore accessible par le lien), sinon null. */
export async function sentPdf(token: string) {
  const found = await readByToken(token);
  if (!found) return null;
  const { data } = await createAdminClient()
    .from("quote_sent_pdfs")
    .select("file_name, pdf")
    .eq("quote_id", found.quote.id)
    .eq("accept_token_hash", hashAcceptToken(token))
    .maybeSingle();
  // bytea renvoyé en hexadécimal : « \x2550… ».
  return data ? { fileName: data.file_name, pdf: Buffer.from(data.pdf.slice(2), "hex") } : null;
}

/** Devis échu : le client est renvoyé vers l'entreprise. */
export function expiredMessage(acceptUntil: string) {
  return `Ce devis n'est plus valable depuis le ${formatDate(dayAfter(acceptUntil))} : contactez l'entreprise qui vous l'a envoyé.`;
}

/** Nom saisi par le client, espaces regroupés ; null s'il est trop court, trop long ou contient des caractères de contrôle. */
function cleanName(value: string) {
  const name = value.replace(/\s+/g, " ").trim();
  if (name.length < ACCEPTED_NAME_MIN || name.length > ACCEPTED_NAME_MAX || /\p{Cc}/u.test(name)) return null;
  return name;
}

/**
 * Enregistre l'acceptation du client : le jeton et la version sont revérifiés au moment de l'écriture (mise à jour
 * conditionnelle), le suivi passe à « Gagné » et les relances à valider du devis sont supprimées. L'entreprise est
 * ensuite prévenue par e-mail ; un échec d'envoi ne remet pas l'acceptation en cause.
 */
export async function acceptQuote(token: string, input: { name: string; agreed: boolean }): Promise<{ error?: string; message?: string }> {
  const found = await readByToken(token);
  if (!found) return { error: ACCEPT_LINK_INVALID };
  const { quote, company } = found;
  const companyName = company.legal_name ?? company.name;
  if (found.accepted) return { error: `Ce devis a déjà été accepté le ${formatDate(quote.accepted_at)}.` };
  if (found.expired && quote.accept_until) return { error: expiredMessage(quote.accept_until) };

  const name = cleanName(input.name);
  if (!name) return { error: `Indiquez votre nom et votre prénom (de ${ACCEPTED_NAME_MIN} à ${ACCEPTED_NAME_MAX} caractères).` };
  if (!input.agreed) return { error: "Cochez la case « J'accepte ce devis et ses conditions »." };

  const admin = createAdminClient();
  const now = new Date().toISOString();
  const positions = (Array.isArray(quote.positions) ? quote.positions : []) as unknown as QuotePosition[];
  const { data: updated, error } = await admin
    .from("quotes")
    .update({
      accepted_at: now,
      accepted_name: name,
      accepted_version: quote.version,
      accepted_title: quote.title,
      accepted_gross: quoteTotals(positions).gross,
      outcome: "gagne",
      outcome_updated_at: now,
      ...nextQuoteMilestones(quote, "gagne", now),
    })
    .eq("id", quote.id)
    .eq("accept_token_hash", hashAcceptToken(token))
    .eq("version", quote.version)
    .eq("sent_version", quote.version)
    .or(`accepted_version.is.null,accepted_version.neq.${quote.version}`)
    // Validité et suivi revérifiés à l'écriture (deux filtres « or » : PostgREST les combine par « et »).
    .gte("accept_until", todayZurich())
    .or("outcome.is.null,outcome.neq.perdu")
    .select("id");
  if (error) return { error: "L'acceptation n'a pas pu être enregistrée : réessayez dans un instant." };
  if (!updated?.length) {
    // Modifié, renvoyé, classé « Perdu », échu ou accepté entre l'affichage de la page et le clic.
    const again = await readByToken(token);
    if (again?.accepted) return { error: `Ce devis a déjà été accepté le ${formatDate(again.quote.accepted_at)}.` };
    if (again?.expired && again.quote.accept_until) return { error: expiredMessage(again.quote.accept_until) };
    return { error: ACCEPT_LINK_INVALID };
  }

  await admin.from("follow_ups").delete().eq("quote_id", quote.id).eq("status", "a_valider");
  await notifyCompany(quote, name, now);

  revalidatePath("/suivi");
  revalidatePath("/statistiques");
  revalidatePath("/a-valider");
  revalidatePath("/");
  revalidatePath(`/entreprises/${quote.company_id}/devis/${quote.id}`);
  return { message: `Merci, votre acceptation a été transmise à ${companyName}.` };
}

/** E-mail à la boîte d'envoi de l'entreprise ; sans réglages d'envoi, l'acceptation se voit seulement dans l'application. */
async function notifyCompany(quote: { id: string; company_id: string; number: string; title: string; positions: unknown }, name: string, acceptedAt: string) {
  try {
    const mail = await mailSettingsSummary(quote.company_id);
    if (!mail) return;
    const gross = quoteTotals((Array.isArray(quote.positions) ? quote.positions : []) as QuotePosition[]).gross;
    const link = `${(await siteUrl()) || "http://localhost:3000"}/entreprises/${quote.company_id}/devis/${quote.id}`;
    await sendCompanyEmail(quote.company_id, {
      to: mail.smtp_user,
      subject: `Devis n° ${quote.number} accepté par ${name}`.slice(0, 200),
      text:
        `Bonjour,\n\nLe devis n° ${quote.number} pour ${quote.title} (CHF ${formatAmount(gross)} TTC) a été accepté en ligne par ${name} ` +
        `le ${formatDateTime(acceptedAt)}.\n\nLe suivi du devis est passé à « Gagné ».\n\nVoir le devis : ${link}`,
    });
  } catch (e) {
    console.error(`Acceptation du devis ${quote.id} : e-mail à l'entreprise impossible`, e);
  }
}
