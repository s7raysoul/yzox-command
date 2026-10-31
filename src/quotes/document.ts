import type { Tables } from "@/lib/database.types";
import type { Logo } from "./logo";
import { quoteTotals, type QuotePosition } from "./positions";

// Données communes aux deux exports du devis (PDF et Excel). Les renseignements de l'entreprise viennent toujours de
// sa fiche ; les explications de l'IA (source des quantités, confiance, remarques) restent dans l'application.

type CompanyFields = Pick<
  Tables<"companies">,
  "name" | "legal_name" | "address" | "phone" | "email" | "website" | "uid_number" | "base_locality" | "signatory_name" | "signatory_role"
>;
type QuoteFields = Pick<Tables<"quotes">, "title" | "client_name" | "client_address" | "positions" | "created_at">;

export const QUOTE_COMPANY_COLUMNS =
  "name, legal_name, address, phone, email, website, uid_number, base_locality, signatory_name, signatory_role, logo_path";

const longDate = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Zurich" });

export type QuoteDocument = ReturnType<typeof quoteDocument>;

/**
 * Contenu du devis exporté. Date imprimée : `date` si elle est donnée (envoi au client), sinon la création du devis ;
 * la même dans le PDF et dans l'Excel.
 */
export function quoteDocument(company: CompanyFields, quote: QuoteFields, logo: Logo | null, date?: string | Date) {
  const positions = (quote.positions ?? []) as unknown as QuotePosition[];
  const companyName = company.legal_name ?? company.name;
  return {
    logo,
    companyName,
    companyLines: [
      ...(company.address ?? "").split(/\r?\n|,\s*(?=\d{4}\b)/).map((l) => l.trim()),
      [company.phone && `Tél. ${company.phone}`, company.email].filter(Boolean).join("   "),
      company.website ?? "",
      company.uid_number ? `IDE ${company.uid_number}` : "",
    ].filter(Boolean),
    clientLines: [quote.client_name ?? "", ...(quote.client_address ?? "").split(/\r?\n/)].map((l) => l.trim()).filter(Boolean),
    title: quote.title,
    place: `${company.base_locality ? `${company.base_locality}, le ` : "Le "}${longDate.format(new Date(date ?? quote.created_at))}`,
    signatory: [company.signatory_name, company.signatory_role].filter(Boolean) as string[],
    positions,
    totals: quoteTotals(positions),
  };
}

/** Nom du fichier téléchargé : « Devis - Entreprise - Chantier.ext », sans caractères interdits. */
export function quoteFileName(companyName: string, title: string, extension: "pdf" | "xlsx") {
  return `Devis - ${companyName} - ${title.slice(0, 60)}.${extension}`.replace(/[\\/:*?"<>|\r\n]/g, "-");
}
