import type { Tables } from "@/lib/database.types";
import type { OfferContent, OfferKind } from "./draft";

/** Bloc de signature texte, repris de la fiche entreprise. */
export function signatureBlock(
  company: Pick<Tables<"companies">, "signature" | "signatory_name" | "signatory_role" | "legal_name" | "name" | "phone" | "website">,
) {
  return (
    company.signature ??
    [company.signatory_name, company.signatory_role, company.legal_name ?? company.name, company.phone, company.website]
      .filter(Boolean)
      .join("\n")
  );
}

/** E-mail envoyé après validation : prise de contact, ou questions à l'adjudicateur pour une offre. */
export function outgoingEmail(
  kind: OfferKind,
  content: OfferContent,
  project: Tables<"projects">,
  company: Tables<"companies">,
) {
  const signature = signatureBlock(company);
  if (kind === "prise_de_contact") {
    return { subject: content.email_subject, text: `${content.email_body}\n\n${signature}` };
  }
  if (content.questions.length === 0) return null;
  const title = project.title ?? project.description ?? "appel d'offres";
  return {
    subject: `Questions — ${title}`,
    text: `Madame, Monsieur,\n\nDans le cadre de l'appel d'offres « ${title} », nous vous remercions de bien vouloir répondre aux questions suivantes :\n\n${content.questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}\n\nAvec nos meilleures salutations,\n\n${signature}`,
  };
}
