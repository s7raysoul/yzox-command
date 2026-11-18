import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { alertTeam } from "@/push/send";
import { adresseDuDevis, quoteByToken, usableQuote } from "./accept";
import { devisPermisIci } from "./adresse-des-devis";
import { lienDuDevis } from "./lien-du-devis";
import { avancerLaRelanceConsultee } from "./relance-consultee";
import { pourLeJournal } from "@/lib/journal";

// Signaux d'intérêt du client sur un devis envoyé (consultations de l'espace client, téléchargements du PDF) et jeton du
// lien gardé chiffré pour les relances. Écrits avec la clé de service à partir du jeton seulement. Serveur seulement.

/** Après 3 secondes de page visible, au plus une consultation comptée par navigateur toutes les 30 minutes. */
export const VIEW_INTERVAL_SECONDS = 30 * 60;

// Robots et aperçus de liens (messageries, réseaux sociaux, antivirus des boîtes mail) : jamais comptés.
const BOT_RE = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp|telegram|skype|slack|discord|linkedin|curl|wget|python|java\//i;

function isBot(userAgent: string | null) {
  return !userAgent || BOT_RE.test(userAgent);
}

/**
 * La visite vient-elle du client ? Ni robot, ni membre de l'équipe connecté : la copie cachée de l'envoi arrive dans la
 * boîte de l'entreprise avec le même lien, qu'un membre peut ouvrir.
 */
export async function isClientVisit(userAgent: string | null) {
  if (isBot(userAgent)) return false;
  const { data } = await (await createClient()).auth.getClaims();
  return !data?.claims;
}

/**
 * Compte une consultation de la page ou un téléchargement du PDF pour ce jeton (devis encore accessible par le lien).
 * À la première consultation, puis au plus une fois par jour, l'équipe reçoit une alerte, sauf pour un devis déjà accepté.
 * Un échec est seulement journalisé : le client ne doit rien remarquer.
 */
export async function recordQuoteSignal(token: string, kind: "page" | "pdf") {
  try {
    const quote = await quoteByToken(token);
    // Sur l'adresse des devis d'une entreprise, seuls ses devis comptent (même règle que la page).
    const found = quote && (await devisPermisIci(quote.company_id)) ? usableQuote(quote) : null;
    if (!found) return;
    const admin = createAdminClient();
    const { data, error } = await admin
      .rpc("record_quote_signal", { p_quote_id: found.quote.id, p_kind: kind, p_alertable: !found.accepted })
      .maybeSingle();
    if (error) throw new Error(error.message);
    // Consulté : la relance de l'envoi avance à quatre jours après lui (src/quotes/relance-consultee.ts). Un échec ne change
    // rien pour le client ni pour l'alerte.
    if (kind === "page") await avancerLaRelanceConsultee(admin, found.quote.id).catch((e) => console.error("Relance du devis consulté non avancée", pourLeJournal(e)));
    if (!data?.alert) return;
    const client = found.quote.client_name?.trim() || "Le client";
    await alertTeam(admin, {
      title: `${client} consulte le devis n° ${found.quote.number}`.slice(0, 120),
      body: (data.views > 1 ? `${found.quote.title}, consulté ${data.views} fois` : `${found.quote.title}, première consultation`).slice(0, 200),
      url: lienDuDevis(found.quote.id),
      tag: `devis-vue-${found.quote.id}`,
    });
  } catch (e) {
    console.error(`Signal « ${kind} » d'un devis non enregistré`, pourLeJournal(e));
  }
}

/**
 * Garde le jeton de l'envoi chiffré (ENCRYPTION_KEY) : les relances du devis remettent le lien au client. Un échec
 * n'annule pas l'envoi déjà parti : les relances partent alors sans le lien.
 */
export async function storeAcceptToken(quoteId: string, token: string, tokenHash: string) {
  try {
    const { error } = await createAdminClient()
      .from("quote_accept_tokens")
      .upsert({ quote_id: quoteId, accept_token_hash: tokenHash, token_encrypted: encryptSecret(token), created_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
  } catch (e) {
    console.error(`Devis ${quoteId} : jeton du lien non gardé pour les relances`, pourLeJournal(e));
  }
}

/**
 * Jeton du dernier envoi, à remettre dans une relance : seulement s'il permet encore d'accepter le devis (même version,
 * ni accepté, ni échu, ni classé « Perdu ») ; sinon null.
 */
async function followUpLink(quoteId: string): Promise<{ token: string; companyId: string } | null> {
  try {
    const admin = createAdminClient();
    const [{ data: stored }, { data: quote }] = await Promise.all([
      admin.from("quote_accept_tokens").select("accept_token_hash, token_encrypted").eq("quote_id", quoteId).maybeSingle(),
      admin.from("quotes").select("accept_token_hash").eq("id", quoteId).maybeSingle(),
    ]);
    if (!stored || !quote || stored.accept_token_hash !== quote.accept_token_hash) return null;
    const token = decryptSecret(stored.token_encrypted);
    const current = await quoteByToken(token);
    const found = current ? usableQuote(current) : null;
    return found && !found.accepted && !found.expired ? { token, companyId: found.quote.company_id } : null;
  } catch (e) {
    console.error(`Devis ${quoteId} : lien du devis non relu pour la relance`, pourLeJournal(e));
    return null;
  }
}

/** Lien de l'espace client à remettre dans une relance (voir followUpLink), sinon null. */
export async function followUpAcceptUrl(quoteId: string) {
  const link = await followUpLink(quoteId);
  return link ? adresseDuDevis(link.companyId, link.token) : null;
}
