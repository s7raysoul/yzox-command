import Anthropic from "@anthropic-ai/sdk";
import type { Tables } from "@/lib/database.types";
import { formatDate } from "@/lib/format";
import { officialReference, vaudFaoNumber } from "@/lib/references";
import { CFC_LABELS } from "@/lib/referentiels";
import type { ContactContent } from "./content";
import type { RecipientKind } from "./resolve";

// Rédaction du message commun d'un chantier gardé au tri : un seul message, signé par une entreprise au nom de toutes les
// entreprises retenues. Même modèle et même mécanique que draftOffer (src/offers/draft.ts).
const MODEL = process.env.OFFER_MODEL || "claude-haiku-5-5";

/** Échec dont le message peut être montré tel quel à l'équipe. */
export class ContactDraftError extends Error {}

const text = { type: "string" };

const CONTACT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["email_subject", "email_body", "cover_letter", "call_script", "missing_info"],
  properties: {
    email_subject: text,
    email_body: text,
    cover_letter: text,
    call_script: text,
    missing_info: { type: "array", items: text },
  },
};

const SYSTEM_PROMPT = `Tu rédiges pour des entreprises de construction de Suisse romande dirigées par la même personne. Tu prépares UN message de prise de contact au sujet d'un projet mis à l'enquête, signé par une seule entreprise (la signataire) au nom de toutes les entreprises retenues.

Règles générales :
- Français de Suisse romande, vouvoiement, ton professionnel, direct et sobre, sans formules creuses.
- N'invente jamais d'informations sur les entreprises (références, certifications, effectif, chiffres) : utilise seulement les profils fournis. S'il manque une information utile, écris [à compléter] dans le texte et ajoute-la dans missing_info.
- Ne mentionne aucun prix, rabais ni montant : le chiffrage reste aux entreprises.
- N'invente pas de faits sur le projet : appuie-toi seulement sur les faits fournis.

Le message commun :
- Un seul message, signé par l'entreprise signataire, au nom de son signataire.
- Présente chaque entreprise retenue par son nom et son métier, et dis qu'elles sont dirigées par la même personne (le signataire) : le destinataire n'a qu'un seul interlocuteur pour tous ces travaux. N'invente jamais d'autre lien entre elles (groupe, holding, consortium, société mère).
- Une seule entreprise retenue : présente-la seule, sans parler d'autres entreprises.
- Cite le chantier : commune, adresse si elle est connue, numéro de dossier, nature des travaux.
- Le but : figurer sur la liste des entreprises consultées pour les soumissions des travaux qui les concernent.
- email_subject : objet court, avec la commune et le numéro de dossier s'il est connu.
- email_body : e-mail de 120 à 180 mots (formule d'appel, présentation, chantier, demande, invitation à répondre, formule de politesse), sans signature : elle est ajoutée automatiquement.
- cover_letter : la même chose en lettre : ligne « Objet : … », formule d'appel, paragraphes séparés par une ligne vide, formule de politesse ; sans en-tête, sans lieu ni date et sans signature, ajoutés automatiquement.
- call_script : trois phrases au plus, à dire au téléphone : qui appelle, à quel sujet (avec le numéro de dossier), puis une question ouverte.
- missing_info : les informations manquantes, une par élément ; liste vide si rien ne manque.

Le destinataire :
- Architecte ou bureau d'études : ton professionnel entre gens du métier.
- Requérant ou propriétaire, peut-être un particulier : ton simple, sans jargon SIA ni abréviations du métier ; dis en une phrase ce que font les entreprises.
- Sans nom de personne à qui s'adresser : « Madame, Monsieur, ».`;

type Company = Tables<"companies">;
type Project = Tables<"projects">;

export type ContactCompany = { company: Company; matchReason: string | null };

const RECIPIENT_LABELS: Record<RecipientKind, string> = {
  architecte: "l'architecte ou le bureau auteur des plans",
  requerant: "le requérant (peut-être un particulier)",
  proprietaire: "le propriétaire (peut-être un particulier)",
};

function lines(entries: [string, unknown][]) {
  return entries
    .map(([label, value]) => `${label} : ${value === null || value === undefined || value === "" ? "non renseigné" : value}`)
    .join("\n");
}

function projectFacts(p: Project, analysisSummary: string | null) {
  const reference = officialReference(p);
  const facts: [string, unknown][] = [
    ["Commune", p.commune ? `${p.commune} (${p.canton})` : p.canton],
    ["Adresse du chantier", p.address],
    ["Parcelle", p.parcel],
    ["Nature des travaux", p.nature],
    ["Numéro officiel du dossier (à citer)", reference && `${reference.label} ${reference.value}`],
    ["N° FAO (dossier communal)", p.source === "vd_camac" ? vaudFaoNumber(p.raw) : null],
    ["Fin d'enquête", formatDate(p.inquiry_end)],
    ["Titre de l'avis", p.title],
    ["Texte de l'avis", p.description?.slice(0, 1500)],
    ["Résumé de l'analyse", analysisSummary],
  ];
  // Faits absents omis : « non renseigné » inviterait l'IA à les réclamer dans le message.
  return facts
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .map(([label, value]) => `${label} : ${value}`)
    .join("\n");
}

function trades(c: Company) {
  return c.cfc_codes.map((code) => (CFC_LABELS[code] ? `${CFC_LABELS[code]} (CFC ${code})` : `CFC ${code}`)).join(", ");
}

/** Rédige le message commun ; la première entreprise de la liste est la signataire. */
export async function draftContact(args: {
  project: Project;
  analysisSummary: string | null;
  companies: ContactCompany[];
  recipientKind: RecipientKind | null;
  recipientName: string | null;
}) {
  const { project, analysisSummary, companies, recipientKind, recipientName } = args;
  const lead = companies[0].company;
  const client = new Anthropic({ maxRetries: 3 });

  const parts = [
    "Tâche : rédiger le message commun de prise de contact pour ce projet mis à l'enquête.",
    "",
    "## Projet",
    projectFacts(project, analysisSummary),
    "",
    "## Destinataire",
    lines([
      ["Type", recipientKind ? RECIPIENT_LABELS[recipientKind] : "inconnu"],
      ["Nom", recipientName],
    ]),
    "",
    "## Entreprise signataire",
    lines([
      ["Nom", lead.legal_name ?? lead.name],
      ["Signataire", [lead.signatory_name, lead.signatory_role].filter(Boolean).join(", ")],
      ["Téléphone", lead.phone],
      ["E-mail", lead.email],
      ["Modèle de lettre de l'entreprise (à suivre pour le ton)", lead.letter_template],
    ]),
    "",
    `## Entreprises retenues (${companies.length})`,
    ...companies.flatMap(({ company, matchReason }, i) => [
      "",
      `### ${i + 1}. ${company.legal_name ?? company.name}${i === 0 ? " (signataire)" : ""}`,
      lines([
        ["Métiers", trades(company)],
        ["Activités", company.activity_description],
        ["Pourquoi ce projet la concerne", matchReason],
        ["Présentation", company.presentation],
        ["Références", company.reference_projects],
        ["Certifications / CCT", company.certifications],
      ]),
    ]),
  ];

  // Repli côté serveur en cas de refus (non disponible pour Haiku).
  const fallback = MODEL.startsWith("claude-haiku")
    ? {}
    : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };

  const message = await client.beta.messages
    .stream({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: parts.join("\n") }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: CONTACT_SCHEMA } },
      ...fallback,
    })
    .finalMessage();

  if (message.stop_reason === "refusal") throw new ContactDraftError("Rédaction refusée par le modèle.");
  if (message.stop_reason === "max_tokens") throw new ContactDraftError("Réponse coupée : texte trop long.");
  const block = message.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new ContactDraftError("Réponse vide du modèle.");

  let content: ContactContent;
  try {
    content = JSON.parse(block.text) as ContactContent;
  } catch {
    throw new ContactDraftError("Réponse illisible du modèle : réessayez.");
  }

  return {
    content,
    model: message.model,
    usage: {
      input:
        message.usage.input_tokens +
        (message.usage.cache_creation_input_tokens ?? 0) +
        (message.usage.cache_read_input_tokens ?? 0),
      output: message.usage.output_tokens,
    },
  };
}
