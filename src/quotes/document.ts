import type { Tables } from "@/lib/database.types";
import { chantierEcrit } from "./chantier-ecrit";
import { nomDuClient, titreDuDevis } from "./ecriture";
import type { Logo } from "./logo";
import { optionsNet, quoteTotals, readPositions, remiseDuDevis } from "./positions";
import type { Presign } from "./presign";

// Données communes aux deux exports du devis (PDF et Excel). Les renseignements de l'entreprise viennent toujours de
// sa fiche ; les explications de l'IA (source des quantités, confiance, remarques) restent dans l'application. Les postes
// en option forment un bloc à part, après les totaux : ils n'y entrent pas.

type CompanyFields = Pick<
  Tables<"companies">,
  | "name"
  | "legal_name"
  | "address"
  | "phone"
  | "email"
  | "website"
  | "uid_number"
  | "base_locality"
  | "signatory_name"
  | "signatory_role"
  | "quote_validity_days"
  | "quote_payment_terms"
>;
type QuoteFields = Pick<Tables<"quotes">, "number" | "title" | "client_name" | "client_address" | "positions" | "created_at"> &
  Partial<Pick<Tables<"quotes">, "discount_kind" | "discount_value" | "cash_discount_percent" | "cash_discount_days" | "intro_text" | "terms_text" | "validity_days">>;

/** Colonnes propres à chaque devis lues pour l'export (rabais, escompte, introduction, conditions, validité). */
export const QUOTE_OWN_COLUMNS = "discount_kind, discount_value, cash_discount_percent, cash_discount_days, intro_text, terms_text, validity_days";

export const QUOTE_COMPANY_COLUMNS =
  "name, legal_name, address, phone, email, website, uid_number, base_locality, signatory_name, signatory_role, quote_validity_days, quote_payment_terms, logo_path";

const longDateFormat = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Zurich" });
// « 1er juin 2026 », comme sur la page du client.
const longDate = { format: (date: Date) => longDateFormat.format(date).replace(/^1 /, "1er ") };
const zurichDay = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Zurich" });

/** Jour (heure suisse) `days` jours après `date`, à midi UTC : le même jour une fois formaté à Zurich, changement d'heure compris. */
function addDays(date: Date, days: number) {
  const [year, month, day] = zurichDay.format(date).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days, 12));
}

/**
 * Le dernier jour de validité imprimé sur le devis (AAAA-MM-JJ) : la date imprimée plus la validité du devis, sinon celle de
 * la fiche de l'entreprise. Le même calcul que le PDF (validUntilDay) : la remise en main propre l'utilise pour sa relance.
 */
export function finDeValidite(printed: string | Date, validityDays: number | null | undefined, companyValidityDays: number): string {
  return zurichDay.format(addDays(new Date(printed), validityDays ?? companyValidityDays));
}

export type QuoteDocument = ReturnType<typeof quoteDocument>;

/**
 * Contenu du devis exporté. Date imprimée : `date` si elle est donnée (envoi au client), sinon la création du devis ;
 * la même dans le PDF et dans l'Excel. La validité (celle du devis, sinon de la fiche) court à partir de cette date. `presign` : signature d'avance du
 * signataire, imprimée dans le PDF seulement.
 */
export function quoteDocument(company: CompanyFields, quote: QuoteFields, logo: Logo | null, date?: string | Date, presign: Presign | null = null) {
  const all = readPositions(quote.positions);
  const positions = all.filter((p) => !p.option);
  const options = all.filter((p) => p.option);
  const companyName = company.legal_name ?? company.name;
  const printed = new Date(date ?? quote.created_at);
  const validUntil = addDays(printed, quote.validity_days ?? company.quote_validity_days);
  return {
    logo,
    companyName,
    number: quote.number,
    companyLines: [
      ...(company.address ?? "").split(/\r?\n|,\s*(?=\d{4}\b)/).map((l) => l.trim()),
      [company.phone && `Tél. ${company.phone}`, company.email].filter(Boolean).join("   "),
      company.website ?? "",
      company.uid_number ? `IDE ${company.uid_number}` : "",
    ].filter(Boolean),
    clientLines: [nomDuClient(quote.client_name), ...(quote.client_address ?? "").split(/\r?\n/)].map((l) => l.trim()).filter(Boolean),
    title: titreDuDevis(quote.title),
    /** Le chantier à écrire (« Chantier : … »), ou null quand le titre ne redit que le client (chantierEcrit). */
    chantier: chantierEcrit(quote.title, quote.client_name),
    place: `${company.base_locality ? `${company.base_locality}, le ` : "Le "}${longDate.format(printed)}`,
    validUntil: `Valable jusqu'au ${longDate.format(validUntil)}`,
    /** Même date en AAAA-MM-JJ : dernier jour où le lien d'acceptation d'un devis envoyé est valable. */
    validUntilDay: zurichDay.format(validUntil),
    paymentTerms: company.quote_payment_terms?.trim() ? `Conditions de paiement : ${company.quote_payment_terms.trim()}` : null,
    /** Texte d'introduction propre à ce devis, au-dessus des postes ; null : aucun (rien n'est écrit). */
    intro: quote.intro_text?.trim() || null,
    /** Conditions propres à ce devis, après celles de la fiche ; null : aucune. */
    terms: quote.terms_text?.trim() || null,
    signatory: [company.signatory_name, company.signatory_role].filter(Boolean) as string[],
    /** Signature d'avance (image), entre « Pour {entreprise} » et le nom du signataire ; null : le blanc pour signer à la main. */
    presign,
    positions,
    /** Rabais et escompte du devis (aucun : SANS_REMISE) ; leurs montants sont dans totals. */
    remise: remiseDuDevis(quote),
    totals: quoteTotals(all, new Set(), remiseDuDevis(quote)),
    /** Postes proposés en option, chiffrés, hors du total ; le client les choisit en acceptant le devis en ligne. */
    options,
    optionsNet: optionsNet(all),
    /** Version acceptée (montants de l'acceptation, readQuoteDocument) : l'Excel les écrit en valeurs, sans formules. */
    frozen: false as boolean,
  };
}

/**
 * Nom du fichier téléchargé : « Devis 2026-001 - Entreprise - Chantier.ext », sans caractères interdits. chantier : celui que
 * le client lit (QuoteDocument.chantier) ; null sans chantier indiqué : « Devis 2026-001 - Entreprise.ext », jamais le client
 * redit comme chantier (décision du patron du 17.11.2026).
 */
export function quoteFileName(number: string, companyName: string, chantier: string | null, extension: "pdf" | "xlsx") {
  return `Devis ${number} - ${companyName}${chantier ? ` - ${chantier.slice(0, 60)}` : ""}.${extension}`.replace(/[\\/:*?"<>|\r\n]/g, "-");
}

/** La propriété « Titre » du PDF : « Devis 2026-001 - Chantier », ou « Devis 2026-001 » sans chantier indiqué (la même règle). */
export function titreDuPdf(number: string, chantier: string | null) {
  return chantier ? `Devis ${number} - ${chantier}` : `Devis ${number}`;
}
