import { AlignmentType, BorderStyle, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import type { Tables } from "@/lib/database.types";
import { bidderInfo } from "./bidder";
import type { OfferContent, OfferKind } from "./draft";

const longDate = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Zurich" });

/** Un paragraphe Word par ligne de texte ; les lignes vides deviennent des espacements. */
function paragraphs(text: string) {
  return text
    .split("\n")
    .map((line) => new Paragraph({ children: [new TextRun(line)], spacing: { after: line.trim() ? 120 : 0 } }));
}

function heading(text: string) {
  return new Paragraph({ text, heading: HeadingLevel.HEADING_2, spacing: { before: 360, after: 160 } });
}

/** Retire une première ligne qui répète le titre de la section. */
function withoutTitle(text: string, title: string) {
  const [first, ...rest] = text.split("\n");
  return first.trim().replace(/[:.]$/, "").toLowerCase() === title.toLowerCase() ? rest.join("\n").trim() : text;
}

function lines(values: (string | null | undefined)[], options: { bold?: boolean } = {}) {
  return values
    .filter((v): v is string => Boolean(v))
    .map((v, i) => new Paragraph({ children: [new TextRun({ text: v, bold: options.bold && i === 0 })] }));
}

const noBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };

/**
 * Le bloc du destinataire du Word : l'adjudicateur d'une offre ; pour une prise de contact, le destinataire de la lettre quand
 * il est connu (destinataireDuWord : nom et adresse, lettre par entreprise depuis la v4.0), sinon exactement le bloc d'avant :
 * l'architecte de l'avis, ou « À l'attention de l'architecte du projet » à l'adresse du chantier.
 */
export function blocDestinataire(kind: OfferKind, project: Pick<Tables<"projects">, "contracting_authority" | "commune" | "architect" | "architect_contact" | "address">, destinataire?: string[] | null) {
  if (kind === "offre") return [project.contracting_authority, project.commune];
  if (destinataire && destinataire.length > 0) return destinataire;
  return project.architect
    ? [project.architect, ...(project.architect_contact?.split(", ") ?? [])]
    : ["À l'attention de l'architecte du projet", project.address, project.commune];
}

/**
 * La date que porte le Word (« Bulle, le … ») : une lettre déjà partie ressort telle qu'elle est partie (prise de contact : le
 * jour de l'envoi, sent_at ; offre : le jour du dépôt, depose_le) ; sinon, la date du jour. Une date illisible : la date du jour.
 */
export function dateDuWord(d: { kind: string; status?: string | null; sent_at?: string | null; depose_le?: string | null }, maintenant: Date): Date {
  const partie = d.kind === "offre" ? d.depose_le : d.status === "envoye" ? d.sent_at : null;
  const le = partie ? new Date(partie) : null;
  return le && !Number.isNaN(le.getTime()) ? le : maintenant;
}

export async function buildOfferDocx(args: {
  kind: OfferKind;
  content: OfferContent;
  company: Tables<"companies">;
  project: Tables<"projects">;
  /** Nom et adresse du destinataire de la lettre (destinataireDuWord) ; absent : le bloc d'avant. */
  destinataire?: string[] | null;
  /** La date de la lettre (dateDuWord) ; absente : la date du jour, comme avant. */
  date?: Date;
}) {
  const { kind, content, company, project } = args;
  const companyName = company.legal_name ?? company.name;

  const children: (Paragraph | Table)[] = [
    // En-tête de l'entreprise
    ...lines([companyName, company.address, [company.phone, company.email, company.website].filter(Boolean).join(" · "), company.uid_number && `IDE ${company.uid_number}`], { bold: true }),
    new Paragraph({ text: "", spacing: { after: 360 } }),
    // Destinataire
    ...lines(blocDestinataire(kind, project, args.destinataire)),
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { before: 360, after: 360 },
      children: [new TextRun(`${company.base_locality ? `${company.base_locality}, le ` : "Le "}${longDate.format(args.date ?? new Date())}`)],
    }),
    ...paragraphs(content.cover_letter),
    new Paragraph({ text: "", spacing: { after: 600 } }),
    ...lines([company.signatory_name, company.signatory_role, companyName]),
    ...(company.signature ? paragraphs(company.signature) : []),
  ];

  if (kind === "offre") {
    children.push(
      new Paragraph({ text: "Renseignements sur le soumissionnaire", heading: HeadingLevel.HEADING_2, pageBreakBefore: true, spacing: { after: 160 } }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: bidderInfo(company).map(
          ([label, value]) =>
            new TableRow({
              children: [
                new TableCell({
                  width: { size: 35, type: WidthType.PERCENTAGE },
                  borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                  children: [new Paragraph({ children: [new TextRun({ text: label, bold: true })] })],
                }),
                new TableCell({
                  borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                  children: [new Paragraph(value ?? "[à compléter]")],
                }),
              ],
            }),
        ),
      }),
    );
    if (content.approach) {
      children.push(
        heading("Organisation et méthodologie"),
        ...paragraphs(withoutTitle(content.approach, "Organisation et méthodologie")),
      );
    }
    if (content.references_intro || company.reference_projects) {
      children.push(heading("Références"));
      if (content.references_intro) children.push(...paragraphs(content.references_intro));
      if (company.reference_projects) children.push(...paragraphs(company.reference_projects));
    }
    if (content.documents_checklist.length > 0) {
      children.push(
        heading("Pièces jointes"),
        ...content.documents_checklist.map((d) => new Paragraph({ children: [new TextRun(`☐  ${d.item}`)], spacing: { after: 80 } })),
      );
    }
    if (content.questions.length > 0) {
      children.push(
        heading("Questions à l'adjudicateur"),
        ...content.questions.map((q, i) => new Paragraph({ children: [new TextRun(`${i + 1}. ${q}`)], spacing: { after: 80 } })),
      );
    }
  }

  const doc = new Document({
    // Les propriétés du fichier disent l'entreprise : « Modifié par » aussi (sinon « Un-named », la valeur de la bibliothèque).
    creator: companyName,
    lastModifiedBy: companyName,
    title: content.email_subject || project.title || "Offre",
    styles: { default: { document: { run: { font: "Arial", size: 21 } } } },
    sections: [{ children }],
  });
  return Packer.toBuffer(doc);
}
