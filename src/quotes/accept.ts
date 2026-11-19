import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { brandColorError, markLetters, normalizeHex } from "@/brand/mark";
import { materialFor, type Material } from "@/brand/material";
import { formatAmount, round2 } from "@/estimates/numbers";
import type { Database } from "@/lib/database.types";
import type { EspaceDeLHote } from "@/lib/hotes";
import { formatDate, formatDateTime, todayZurich } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { isEmail } from "@/lib/validation";
import { mailSettingsSummary, sendCompanyEmail } from "@/mail/send";
import { signatureBlock } from "@/offers/emails";
import { nextQuoteMilestones } from "@/offers/outcomes";
import { alertTeam } from "@/push/send";
import { adresseDeLApplication, debutDesLiensClient, devisPermisIci } from "./adresse-des-devis";
import { ambianceFor, type Ambiance } from "./ambiance";
import { displayPositions, quoteAmounts } from "./amounts";
import { hasClientLink } from "./channel";
import { hashAcceptToken, TOKEN_RE } from "./jeton";
import { ACCEPTED_NAME_MAX, ACCEPTED_NAME_MIN, acceptConsent } from "./client-space-rules";
import { loadLogo, type Logo } from "./logo";
import { parseChosenOptions, quoteOptions, quoteTotals, readPositions, remiseDuDevis, SANS_REMISE, type QuotePosition, type Remise } from "./positions";
import { pngDataUrl, readSentPresign } from "./presign";
import { parseSignature, proofHash, sha256Hex } from "./signature";
import { pickQuoteSite, type QuoteSite } from "./site";
import { lienDuDevis } from "./lien-du-devis";
import { lirePdfEnvoye } from "./pdf-envoye";
import { chantierEcrit } from "./chantier-ecrit";
import { pourLeJournal } from "@/lib/journal";

// Acceptation d'un devis en ligne par le client, depuis le lien personnel de l'e-mail d'envoi ou du lien de signature partagé
// par le patron (WhatsApp, SMS). Le lien porte un jeton
// aléatoire dont seule l'empreinte est enregistrée ; il ne vaut que pour la version envoyée, jusqu'à la fin de sa validité,
// et plus du tout si l'équipe a classé le devis « Perdu ». Pages publiques : tout est lu et écrit avec la clé de service,
// à partir de l'empreinte du jeton seulement (aucun autre devis n'est accessible). Serveur seulement.

/** Message unique pour un jeton inconnu, un devis supprimé, modifié depuis l'envoi ou perdu : rien ne permet de les distinguer. */
export const ACCEPT_LINK_INVALID = "Ce lien n'est plus valable : contactez l'entreprise qui vous a envoyé le devis.";

// Jeton : format et empreinte dans ./jeton.ts (lu aussi par le proxy).
export { hashAcceptToken };

/** Nouveau jeton d'acceptation (un par envoi) et son empreinte, seule enregistrée sur le devis. */
export function newAcceptToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashAcceptToken(token) };
}

/**
 * Adresse du devis pour le client (e-mail du devis, lien à partager, « Copier le lien », relance et son aperçu) : sur
 * l'adresse des devis de l'entreprise si elle est vérifiée (https://devis.son-entreprise.ch), sinon sur l'adresse de
 * l'application (APP_URL en production, l'adresse de la requête en local). Seul endroit qui fabrique ce lien.
 */
export async function adresseDuDevis(companyId: string, token: string) {
  return `${await debutDesLiensClient(companyId)}/devis/accepter/${token}`;
}

/**
 * Garde le PDF envoyé avec ce jeton : la page du client sert ce document-là, même si les réglages de l'entreprise changent
 * ensuite. Un échec n'annule pas l'envoi déjà parti : la page n'offre alors simplement pas le téléchargement.
 */
export async function storeSentPdf(quoteId: string, tokenHash: string, pdf: Buffer, fileName: string) {
  // Une ligne par devis : la signature figée d'un envoi précédent est effacée ici, `storeSentPresign` pose ensuite la nouvelle.
  const { error } = await createAdminClient().from("quote_sent_pdfs").upsert({
    quote_id: quoteId,
    accept_token_hash: tokenHash,
    file_name: fileName.slice(0, 300),
    pdf: `\\x${pdf.toString("hex")}`,
    created_at: new Date().toISOString(),
    presign_png: null,
    presign_name: null,
    presign_role: null,
    presign_at: null,
  });
  if (error) console.error(`Devis ${quoteId} : PDF envoyé non enregistré`, error.message);
}

// Champs de la fiche de l'entreprise affichés au client : coordonnées, présentation, sceau et couleur, rien d'interne.
// Partagés avec l'aperçu « Voir comme le client », qui les lit avec la session de l'équipe.
export const ACCEPT_COMPANY_COLUMNS =
  "name, legal_name, logo_path, cfc_codes, phone, email, website, address, signatory_name, signatory_role, contact_name, presentation, reference_projects, certifications, insurance_rc, founded_year, employees_count, uid_number, quote_payment_terms, signature, mark_letters, brand_color";

// Lieu des travaux : le projet lié (jamais recopié sur le devis), sinon l'adresse du client localisée.
const QUOTE_COLUMNS =
  `id, company_id, status, number, title, version, sent_at, sent_version, sent_channel, signed_on_paper_on, positions, total, outcome, outcome_amount, replied_at, quoted_at, accept_until, accepted_at, accepted_name, accepted_version, accepted_title, accepted_net, accepted_gross, client_name, client_address, sent_to, project_id, site_lat, site_lon, site_label, show_site, discount_kind, discount_value, cash_discount_percent, cash_discount_days, intro_text, terms_text, validity_days, projects(lat, lon, address, commune, canton), companies(${ACCEPT_COMPANY_COLUMNS})` as const;

/** Lendemain du dernier jour de validité (AAAA-MM-JJ), pour « n'est plus valable depuis le … ». */
function dayAfter(day: string) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/**
 * Devis désigné par le jeton, s'il est encore valable (envoyé par e-mail ou par un lien, non modifié depuis l'envoi, pas
 * classé « Perdu ») ;
 * `expired` : la date de validité imprimée sur le devis est passée, il ne peut plus être accepté.
 */
async function readByToken(token: string, espace?: EspaceDeLHote) {
  const quote = await quoteByToken(token);
  return quote && (await devisPermisIci(quote.company_id, espace)) ? usableQuote(quote) : null;
}

/** Devis qui porte ce jeton, quel que soit son état (la page d'un lien périmé garde les coordonnées de l'entreprise). */
export async function quoteByToken(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const { data: quote } = await createAdminClient().from("quotes").select(QUOTE_COLUMNS).eq("accept_token_hash", hashAcceptToken(token)).maybeSingle();
  return quote?.companies ? quote : null;
}

/**
 * Devis dont ce jeton vient d'un envoi remplacé depuis par un nouvel envoi (devis modifié et renvoyé, ou renvoyé à une autre
 * adresse) : il ne sert plus qu'à montrer l'entreprise et à demander une nouvelle version, jamais à accepter ni télécharger.
 */
export async function replacedQuoteByToken(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const admin = createAdminClient();
  const hash = hashAcceptToken(token);
  const { data: sent } = await admin.from("quote_sent_tokens").select("quote_id").eq("accept_token_hash", hash).maybeSingle();
  if (!sent) return null;
  // Jeton du dernier envoi : ce n'est pas un lien remplacé (quoteByToken le lit).
  const { data: quote } = await admin
    .from("quotes")
    .select(QUOTE_COLUMNS)
    .eq("id", sent.quote_id)
    .or(`accept_token_hash.is.null,accept_token_hash.neq.${hash}`)
    .maybeSingle();
  return quote?.companies ? quote : null;
}

export type TokenQuote = NonNullable<Awaited<ReturnType<typeof quoteByToken>>>;

export function usableQuote(quote: TokenQuote) {
  // Remis en main propre depuis (nouvelle version notée sans lien) : l'ancien lien n'ouvre plus le devis.
  if (!quote.companies || quote.status !== "done" || !hasClientLink(quote) || quote.sent_version === null) return null;
  // Signé sur papier (20261117230000) : la base refuse la signature en ligne ; le lien ne l'offre plus (« Ce lien n'est plus
  // valable : contactez l'entreprise… »), au lieu d'un formulaire qui ne pourrait qu'échouer.
  if (quote.signed_on_paper_on) return null;
  // Devis accepté dans la version envoyée, même s'il a été modifié depuis : le client retrouve son acceptation.
  const accepted = quote.accepted_at !== null && quote.accepted_version === quote.sent_version;
  if (!accepted && (quote.version !== quote.sent_version || quote.outcome === "perdu" || !quote.accept_until)) return null;
  const expired = !accepted && quote.accept_until !== null && quote.accept_until < todayZurich();
  return { quote, company: quote.companies, accepted, expired };
}

/** Entreprise telle que le client la voit : seulement les champs remplis de sa fiche. */
export type AcceptCompany = {
  name: string;
  logo: Logo | null;
  /** Lettres du sceau (choisies, sinon calculées d'après le nom). */
  mark: string;
  /** Matière du métier, pour la hachure du sceau et de la bande de repli. */
  material: Material;
  /** Couleur des boutons de l'espace client (« #RRGGBB » lisible sous un texte blanc) ; null : encre neutre. */
  brandColor: string | null;
  ambiance: Ambiance;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  /** Signataire des devis, à défaut la personne de contact de la fiche. */
  contactName: string | null;
  contactRole: string | null;
  presentation: string | null;
  references: string | null;
  certifications: string | null;
  insurance: string | null;
  foundedYear: number | null;
  employees: number | null;
  uid: string | null;
};

/** Poste montré au client : jamais la source des quantités, la confiance ni les remarques de l'IA. */
export type AcceptPosition = Pick<QuotePosition, "cfc" | "designation" | "quantity" | "unit" | "unit_price" | "total" | "option">;

/** Option cochée par le client en signant, telle qu'elle lui était présentée (gardée dans la preuve). */
export type ChosenOption = { index: number; designation: string; quantity: number; unit: string | null; unit_price: number | null; total: number | null };

/** Options de la preuve d'acceptation (colonne jsonb), relues sans faire confiance à leur forme. */
export function readChosenOptions(value: unknown): ChosenOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((o) =>
    o && typeof o === "object" && typeof o.designation === "string"
      ? [
          {
            index: Number(o.index),
            designation: o.designation,
            quantity: Number(o.quantity),
            unit: typeof o.unit === "string" ? o.unit : null,
            unit_price: typeof o.unit_price === "number" ? o.unit_price : null,
            total: typeof o.total === "number" ? o.total : null,
          },
        ]
      : [],
  );
}

/** « avec 2 options : Peinture des radiateurs (CHF 450.00 HT), … » pour les e-mails et l'alerte ; vide sans option. */
export function chosenOptionsSentence(options: ChosenOption[]) {
  if (options.length === 0) return "";
  const list = options.map((o) => `${o.designation}${o.total !== null ? ` (CHF ${formatAmount(o.total)} HT)` : ""}`).join(", ");
  return options.length === 1 ? `avec l'option ${list}` : `avec ${options.length} options : ${list}`;
}

export type AcceptView =
  | {
      state: "invalid";
      /** Entreprise du devis quand le jeton est connu (devis modifié ou renvoyé depuis l'envoi, ou classé « Perdu ») ; null sinon. */
      company: AcceptCompany | null;
      number: string | null;
      /** Le lien d'un envoi remplacé depuis par un nouvel envoi par e-mail ou par un lien (« corriger puis renvoyer »). */
      nouvelleVersion?: boolean;
      /** Ce lien portait une version plus ancienne (le devis a été corrigé), sinon la même version a seulement été renvoyée. */
      corrige?: boolean;
    }
  | {
      state: "open" | "accepted" | "expired";
      company: AcceptCompany;
      number: string;
      title: string;
      clientName: string | null;
      clientAddress: string | null;
      /** Date d'envoi, imprimée sur le PDF. */
      sentAt: string | null;
      gross: number;
      /** Dernier jour de validité (AAAA-MM-JJ), sauf pour un devis accepté. */
      validUntil: string | null;
      /** Jours restants jusqu'au dernier jour de validité compris (0 : dernier jour) ; null pour un devis accepté. */
      daysLeft: number | null;
      acceptedAt: string | null;
      acceptedName: string | null;
      /** Options cochées par le client en signant (devis accepté) ; vide sinon. */
      chosenOptions: ChosenOption[];
      /** E-mail de confirmation (avec le PDF accepté) parti au client après sa signature. */
      confirmationSent: boolean;
      /** PDF téléchargeable : celui envoyé avec ce lien, s'il a été gardé. */
      pdf: boolean;
      /** Postes et totaux de la version envoyée ; null si le devis accepté a été modifié depuis (le PDF fait foi). */
      detail: AcceptDetail | null;
      /** Rabais et escompte du devis (SANS_REMISE : aucun), pour le total qui se met à jour avec les options. */
      remise: Remise;
      /** Introduction et conditions propres à ce devis ; null : rien n'est écrit. */
      intro: string | null;
      terms: string | null;
      paymentTerms: string | null;
      /** Lieu des travaux pour la vue aérienne ; null : photo d'ambiance du métier. */
      site: QuoteSite | null;
      /** Signature d'avance du signataire de l'entreprise, figée à l'envoi (image en data URL) ; null sans elle. */
      presign: AcceptPresign | null;
    };

/** Vue d'un devis lisible (ouvert, accepté ou échu), commune à la page du client et à l'aperçu de l'équipe. */
export type OpenAcceptView = Exclude<AcceptView, { state: "invalid" }>;

export type AcceptDetail = { positions: AcceptPosition[]; totals: ReturnType<typeof quoteTotals> };

export type AcceptPresign = { src: string; name: string; role: string | null; at: string };

function filled(value: string | null | undefined) {
  const text = value?.trim();
  return text ? text : null;
}

/** Champs de l'entreprise lus par ACCEPT_COMPANY_COLUMNS. */
export type AcceptCompanyRow = TokenQuote["companies"];

/**
 * Entreprise montrée au client, lue avec la clé de service (page publique) ou la session de l'équipe (aperçu). Une couleur
 * trop claire pour un texte blanc est ignorée : l'encre neutre la remplace.
 */
export async function companyCard(client: SupabaseClient<Database>, company: AcceptCompanyRow): Promise<AcceptCompany> {
  const signatory = filled(company.signatory_name);
  const brand = normalizeHex(company.brand_color);
  return {
    name: company.legal_name ?? company.name,
    logo: await loadLogo(client, company.logo_path),
    mark: markLetters(company.name, company.mark_letters),
    material: materialFor(company.cfc_codes),
    brandColor: brand && !brandColorError(brand) ? brand : null,
    ambiance: ambianceFor(company.cfc_codes ?? []),
    phone: filled(company.phone),
    email: filled(company.email),
    website: filled(company.website),
    address: filled(company.address),
    contactName: signatory ?? filled(company.contact_name),
    contactRole: signatory ? filled(company.signatory_role) : null,
    presentation: filled(company.presentation),
    references: filled(company.reference_projects),
    certifications: filled(company.certifications),
    insurance: filled(company.insurance_rc),
    foundedYear: company.founded_year,
    employees: company.employees_count,
    uid: filled(company.uid_number),
  };
}

/** Nombre de jours entre aujourd'hui (heure suisse) et `day` (AAAA-MM-JJ). */
function daysUntil(day: string) {
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${todayZurich()}T00:00:00Z`)) / 86_400_000);
}

/**
 * Ce que la page publique affiche pour ce jeton. Un devis accepté montre le titre et le total acceptés, pas ceux d'une
 * version modifiée depuis. Un lien qui ne vaut plus garde l'entreprise du devis, pour que le client puisse la joindre.
 * Sur l'adresse des devis d'une entreprise, seuls ses devis s'ouvrent : tout autre jeton reçoit la page neutre, sans nom
 * d'entreprise. `espace` : celui de la requête en cours, s'il n'est pas donné.
 */
export async function acceptView(token: string, espace?: EspaceDeLHote): Promise<AcceptView> {
  const quote = await quoteByToken(token);
  const admin = createAdminClient();
  if (!quote) {
    const replaced = await replacedQuoteByToken(token);
    // Sur l'adresse d'une autre entreprise (ou un jeton inconnu) : la page neutre, sans nom, même pour un lien remplacé.
    if (!replaced || !(await devisPermisIci(replaced.company_id, espace))) return { state: "invalid", company: null, number: null };
    const nouvelleVersion = hasClientLink(replaced) && replaced.sent_version === replaced.version;
    // La version que portait ce lien (journal des envois) : plus ancienne, le devis a été corrigé ; la même, seulement
    // renvoyé (autre adresse, lien remplacé). Inconnue : on ne dit pas « corrigé ».
    const { data: envoi } = nouvelleVersion
      ? await admin.from("quote_envois").select("version").eq("accept_token_hash", hashAcceptToken(token)).limit(1).maybeSingle()
      : { data: null };
    return {
      state: "invalid",
      company: await companyCard(admin, replaced.companies),
      number: replaced.number,
      // Un envoi plus récent, par e-mail ou par un lien, porte le devis : une nouvelle version, ou un nouveau lien, a été envoyé.
      nouvelleVersion,
      corrige: nouvelleVersion && envoi?.version != null && replaced.sent_version !== null && envoi.version < replaced.sent_version,
    };
  }
  if (!(await devisPermisIci(quote.company_id, espace))) return { state: "invalid", company: null, number: null };
  const found = usableQuote(quote);
  if (!found) return { state: "invalid", company: await companyCard(admin, quote.companies), number: quote.number };
  const { accepted, expired } = found;
  const positions = readPositions(quote.positions);
  const tokenHash = hashAcceptToken(token);
  const [company, { count }, presign, { data: proof }] = await Promise.all([
    companyCard(admin, quote.companies),
    admin.from("quote_sent_pdfs").select("quote_id", { count: "exact", head: true }).eq("quote_id", quote.id).eq("accept_token_hash", tokenHash),
    readSentPresign(admin, quote.id, tokenHash),
    accepted && quote.accepted_version !== null
      ? admin
          .from("quote_acceptances")
          .select("confirmation_sent_at, chosen_options")
          .eq("quote_id", quote.id)
          .eq("quote_version", quote.accepted_version)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const showDetail = !accepted || quote.accepted_version === quote.version;
  const chosenOptions = accepted ? readChosenOptions(proof?.chosen_options) : [];
  return {
    state: accepted ? "accepted" : expired ? "expired" : "open",
    company,
    number: quote.number,
    title: accepted ? (quote.accepted_title ?? quote.title) : quote.title,
    clientName: filled(quote.client_name),
    clientAddress: filled(quote.client_address),
    sentAt: quote.sent_at,
    gross: accepted && quote.accepted_gross !== null ? Number(quote.accepted_gross) : quoteTotals(positions, new Set(), remiseDuDevis(quote)).gross,
    validUntil: accepted ? null : quote.accept_until,
    daysLeft: accepted || !quote.accept_until ? null : daysUntil(quote.accept_until),
    acceptedAt: accepted ? quote.accepted_at : null,
    acceptedName: accepted ? quote.accepted_name : null,
    chosenOptions,
    confirmationSent: Boolean(proof?.confirmation_sent_at),
    pdf: Boolean(count),
    detail: showDetail ? quoteDetail(quote, new Set(chosenOptions.map((o) => o.index))) : null,
    remise: remiseDuDevis(quote),
    intro: filled(quote.intro_text),
    terms: filled(quote.terms_text),
    paymentTerms: filled(quote.companies.quote_payment_terms),
    site: pickQuoteSite({ project: quote.projects, quote }),
    presign: presign ? { src: pngDataUrl(presign.png), name: presign.name, role: presign.role, at: presign.at } : null,
  };
}

/**
 * Postes et totaux de la version courante tels que le client les voit : pour la version acceptée, les lignes qui font le HT
 * accepté (displayPositions), jamais un recalcul qui diffère d'un centime ; sinon le calcul de la version. Les totaux sont
 * ceux du devis de base (les options choisies ont leur bloc) : sans option choisie, exactement le HT et le TTC acceptés.
 */
export function quoteDetail(quote: Parameters<typeof displayPositions>[0], chosen: ReadonlySet<number> = new Set()): AcceptDetail {
  const detail = acceptDetail(displayPositions(quote, chosen), remiseDuDevis(quote));
  const amounts = quoteAmounts(quote, chosen);
  if (amounts.source === "accepte" && chosen.size === 0) {
    detail.totals = { ...detail.totals, net: amounts.net, vat: round2(amounts.gross - amounts.net), gross: amounts.gross };
  }
  return detail;
}

/** Postes montrés au client et totaux de la version donnée. */
export function acceptDetail(positions: QuotePosition[], remise: Remise = SANS_REMISE): AcceptDetail {
  return {
    positions: positions.map((p) => ({
      cfc: p.cfc,
      designation: p.designation,
      quantity: p.quantity,
      unit: p.unit,
      unit_price: p.unit_price,
      total: p.total,
      option: p.option === true,
    })),
    totals: quoteTotals(positions, new Set(), remise),
  };
}

/** PDF envoyé avec ce jeton (devis encore accessible par le lien, sur cet hôte), sinon null. */
export async function sentPdf(token: string, espace?: EspaceDeLHote) {
  const found = await readByToken(token, espace);
  return found ? storedPdf(found.quote.id, hashAcceptToken(token)) : null;
}

/** Le PDF parti avec ce lien (journal des envois, sinon le dernier gardé s'il porte ce jeton). */
function storedPdf(quoteId: string, tokenHash: string) {
  return lirePdfEnvoye(createAdminClient(), quoteId, tokenHash);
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
 * Ce que le client envoie en signant (avec les rangs des options cochées, en JSON), plus l'adresse IP et le navigateur lus
 * par le serveur (hachés dans la preuve).
 */
export type AcceptInput = { name: string; agreed: boolean; signature: string; options: string; ip: string | null; userAgent: string | null };

/** Refus d'un devis déjà accepté, échu, ou d'un lien qui ne vaut plus, relu après un échec d'écriture. */
async function acceptRefusal(token: string) {
  const again = await readByToken(token);
  if (again?.accepted) return { error: `Ce devis a déjà été accepté le ${formatDate(again.quote.accepted_at)}.` };
  if (again?.expired && again.quote.accept_until) return { error: expiredMessage(again.quote.accept_until) };
  return { error: ACCEPT_LINK_INVALID };
}

/**
 * Enregistre l'acceptation signée du client. La preuve (signature, empreinte du PDF envoyé, texte de la case, IP et
 * navigateur hachés) et le devis sont écrits ensemble par une fonction de la base, en une seule transaction : le jeton, la
 * version, la validité et le suivi y sont revérifiés, et sans écriture sur le devis aucune preuve n'est gardée. Le suivi
 * passe à « Gagné » et les relances à valider du devis sont supprimées. Ensuite : e-mail à l'entreprise, confirmation au
 * client avec le PDF accepté et alerte à l'équipe ; un échec d'envoi ne remet pas l'acceptation en cause.
 */
export async function acceptQuote(token: string, input: AcceptInput, espace?: EspaceDeLHote): Promise<{ error?: string; message?: string }> {
  const found = await readByToken(token, espace);
  if (!found) return { error: ACCEPT_LINK_INVALID };
  const { quote, company } = found;
  const companyName = company.legal_name ?? company.name;
  if (found.accepted) return { error: `Ce devis a déjà été accepté le ${formatDate(quote.accepted_at)}.` };
  if (found.expired && quote.accept_until) return { error: expiredMessage(quote.accept_until) };

  const positions = readPositions(quote.positions);
  // Rangs relus sur la version envoyée, la seule que le lien permet d'accepter (revérifiée à l'écriture).
  const chosen = parseChosenOptions(input.options, positions);
  if (!chosen) return { error: "Les options choisies n'ont pas pu être lues : rechargez la page et cochez-les à nouveau." };
  const consent = acceptConsent(chosen.size);

  const name = cleanName(input.name);
  if (!name) return { error: `Indiquez votre nom et votre prénom (de ${ACCEPTED_NAME_MIN} à ${ACCEPTED_NAME_MAX} caractères).` };
  if (!input.agreed) return { error: `Cochez la case « ${consent} ».` };
  const signature = parseSignature(input.signature);
  if ("error" in signature) return { error: signature.error };

  const admin = createAdminClient();
  const now = new Date().toISOString();
  const tokenHash = hashAcceptToken(token);
  const { net, gross } = quoteTotals(positions, chosen, remiseDuDevis(quote));
  const options: ChosenOption[] = quoteOptions(positions)
    .filter((o) => chosen.has(o.index))
    .map((o) => ({ index: o.index, designation: o.designation, quantity: o.quantity, unit: o.unit, unit_price: o.unit_price, total: o.total }));
  const pdf = await storedPdf(quote.id, tokenHash);
  const milestones = nextQuoteMilestones(quote, "gagne", now);

  const { data: proofId, error } = await admin.rpc("accept_quote_signed", {
    p_quote_id: quote.id,
    p_version: quote.version,
    p_token_hash: tokenHash,
    p_accepted_at: now,
    p_name: name,
    p_title: quote.title,
    p_gross: gross,
    p_net: net,
    p_chosen_options: options,
    p_replied_at: milestones.replied_at ?? undefined,
    p_quoted_at: milestones.quoted_at ?? undefined,
    p_consent_text: consent,
    p_signature_png: `\\x${signature.png.toString("hex")}`,
    p_pdf_sha256: pdf ? sha256Hex(pdf.pdf) : undefined,
    p_ip_hash: input.ip ? proofHash(input.ip) : undefined,
    p_user_agent_hash: input.userAgent ? proofHash(input.userAgent) : undefined,
  });
  // Déjà une preuve pour cette version (acceptation simultanée depuis un autre appareil), ou devis modifié, renvoyé, classé
  // « Perdu », échu ou accepté entre l'affichage de la page et le clic : rien n'a été écrit.
  if (error?.code === "23505" || (!error && !proofId)) return acceptRefusal(token);
  if (error || !proofId) {
    console.error(`Acceptation du devis ${quote.id} non enregistrée`, error?.message);
    return { error: "L'acceptation n'a pas pu être enregistrée : réessayez dans un instant." };
  }

  // Signé : la base a effacé la prochaine relance et retiré les relances à valider dans la même écriture que la signature
  // (accept_quote_signed et quotes_signe_relances, 20261117260000) ; plus rien à faire ici.
  const accepted = { ...quote, gross, name, acceptedAt: now, options };
  const [confirmed] = await Promise.all([
    confirmToClient(accepted, company, pdf),
    notifyCompany(accepted),
    alertTeam(admin, {
      title: `Devis n° ${quote.number} accepté par ${name}`.slice(0, 120),
      body: `${quote.title}, CHF ${formatAmount(gross)} TTC${options.length > 0 ? `, ${options.length === 1 ? "1 option" : `${options.length} options`}` : ""}`.slice(0, 200),
      // L'alerte ouvre la page du devis signé : la suite (date de début des travaux) s'y fixe.
      url: lienDuDevis(quote.id),
      tag: `devis-${quote.id}`,
    }),
  ]);
  if (confirmed) await admin.from("quote_acceptances").update({ confirmation_sent_at: new Date().toISOString() }).eq("id", proofId);

  // Le devis signé : sa page, l'étape Devis de Chantiers, l'accueil, les Statistiques, sa relance retirée.
  // « next/cache » chargé ici seulement : ce module est aussi chargé par les tâches de fond de Netlify, hors de Next
  // (src/jobs/fonctions-sans-next.test.ts).
  const { revalidatePath } = await import("next/cache");
  for (const path of [lienDuDevis(quote.id), "/chantiers", "/", "/statistiques", "/lettres-et-offres"]) revalidatePath(path);
  return { message: `Merci, votre acceptation a été transmise à ${companyName}.` };
}

type AcceptedQuote = {
  id: string;
  company_id: string;
  number: string;
  title: string;
  client_name: string | null;
  sent_to: string | null;
  gross: number;
  name: string;
  acceptedAt: string;
  options: ChosenOption[];
};

/** « pour Villa Dupont, Pully » ; rien quand aucun chantier n'a été indiqué (chantierEcrit). */
function chantierPhrase(quote: { title: string; client_name: string | null }) {
  const chantier = chantierEcrit(quote.title, quote.client_name);
  return chantier ? ` pour ${chantier}` : "";
}

/** Phrase des options pour un e-mail : « , avec l'option … » ; rien sans option. */
function optionsClause(options: ChosenOption[]) {
  return options.length > 0 ? `, ${chosenOptionsSentence(options)}` : "";
}

/** Lien vers la page du devis dans l'application, pour les e-mails et alertes de l'équipe. */
async function quoteAppLink(quote: { id: string; company_id: string }) {
  return `${await adresseDeLApplication()}${lienDuDevis(quote.id)}`;
}

/** E-mail à la boîte d'envoi de l'entreprise ; sans réglages d'envoi, l'acceptation se voit seulement dans l'application. */
async function notifyCompany(quote: AcceptedQuote) {
  try {
    const mail = await mailSettingsSummary(quote.company_id);
    if (!mail) return;
    await sendCompanyEmail(quote.company_id, {
      to: mail.smtp_user,
      subject: `Devis n° ${quote.number} accepté par ${quote.name}`.slice(0, 200),
      text:
        `Bonjour,\n\nLe devis n° ${quote.number} pour ${quote.title} (CHF ${formatAmount(quote.gross)} TTC${optionsClause(quote.options)}) a été accepté ` +
        `et signé en ligne par ${quote.name} le ${formatDateTime(quote.acceptedAt)}.\n\nLe suivi du devis est passé à « Gagné ». La signature et la preuve ` +
        `de l'acceptation figurent sur la page du devis.\n\nVoir le devis : ${await quoteAppLink(quote)}`,
    });
  } catch (e) {
    console.error(`Acceptation du devis ${quote.id} : e-mail à l'entreprise impossible`, pourLeJournal(e));
  }
}

/**
 * Confirmation au client, à l'adresse où le devis a été envoyé, depuis la boîte de l'entreprise : prochaine étape et
 * PDF accepté (celui envoyé avec le lien) en pièce jointe. Renvoie true si l'e-mail est parti.
 */
async function confirmToClient(quote: AcceptedQuote, company: TokenQuote["companies"], pdf: { fileName: string; pdf: Buffer } | null) {
  if (!isEmail(quote.sent_to)) return false;
  try {
    if (!(await mailSettingsSummary(quote.company_id))) return false;
    const companyName = company.legal_name ?? company.name;
    await sendCompanyEmail(quote.company_id, {
      to: quote.sent_to,
      subject: `Confirmation : devis n° ${quote.number} accepté`.slice(0, 200),
      text:
        // Sans chantier indiqué (le titre ne redit que le client), pas de « pour {nom du client} » (point A).
        `Bonjour,\n\nNous avons bien reçu votre acceptation du devis n° ${quote.number}${chantierPhrase(quote)} ` +
        `(CHF ${formatAmount(quote.gross)} TTC${optionsClause(quote.options)}), signée en ligne par ${quote.name} le ${formatDateTime(quote.acceptedAt)}.\n\n` +
        `Prochaine étape : ${companyName} vous contactera pour planifier les travaux.\n\n` +
        (pdf ? "Vous trouverez ci-joint le devis accepté.\n\n" : "") +
        `Merci de votre confiance.\n\nMeilleures salutations\n\n${signatureBlock(company)}`,
      attachments: pdf ? [{ filename: pdf.fileName, content: pdf.pdf, contentType: "application/pdf" }] : undefined,
    });
    return true;
  } catch (e) {
    console.error(`Acceptation du devis ${quote.id} : confirmation au client impossible`, pourLeJournal(e));
    return false;
  }
}
