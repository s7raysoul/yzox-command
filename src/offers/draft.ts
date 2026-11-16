import Anthropic from "@anthropic-ai/sdk";
import { metiersEnMots } from "@/companies/carte";
import { docTypeLabel } from "@/documents/types";
import type { Tables } from "@/lib/database.types";
import { formatDate, formatDateTime } from "@/lib/format";
import { officialReference, vaudFaoNumber } from "@/lib/references";

// Modèle par défaut : Claude Haiku 5.5 (choix de l'utilisateur, rédaction économique). OFFER_MODEL permet d'en choisir un autre.
const MODEL = process.env.OFFER_MODEL || "claude-haiku-5-5";

export type OfferKind = "offre" | "prise_de_contact";

export type OfferContent = {
  email_subject: string;
  email_body: string;
  cover_letter: string;
  approach: string;
  references_intro: string;
  documents_checklist: { item: string; status: "dans_le_profil" | "a_preparer" | "a_verifier"; note: string }[];
  questions: string[];
  follow_up: string;
  internal_notes: string[];
  missing_info: string[];
  /**
   * Aide-mémoire pour un contact par téléphone (prise de contact) : trois points courts (qui nous sommes, pourquoi ce chantier,
   * ce que nous proposons) et la question à poser. Écrit dans la même rédaction que la lettre, jamais envoyé à personne ;
   * absent des lettres écrites avant (aideMemoireDe).
   */
  aide_memoire?: { points: string[]; question: string };
};

/** L'aide-mémoire d'une lettre (points et question), ou null : lettre d'avant, offre, ou rien d'écrit. */
export function aideMemoireDe(content: unknown): { points: string[]; question: string } | null {
  const a = content && typeof content === "object" ? (content as { aide_memoire?: unknown }).aide_memoire : null;
  if (!a || typeof a !== "object") return null;
  const { points, question } = a as { points?: unknown; question?: unknown };
  const lus = Array.isArray(points) ? points.filter((p): p is string => typeof p === "string" && p.trim() !== "").map((p) => p.trim()) : [];
  const q = typeof question === "string" ? question.trim() : "";
  return lus.length === 0 && !q ? null : { points: lus, question: q };
}

const text = { type: "string" };
const stringList = { type: "array", items: { type: "string" } };

const OFFER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "email_subject",
    "email_body",
    "cover_letter",
    "approach",
    "references_intro",
    "documents_checklist",
    "questions",
    "follow_up",
    "internal_notes",
    "missing_info",
    "aide_memoire",
  ],
  properties: {
    email_subject: text,
    email_body: text,
    cover_letter: text,
    approach: text,
    references_intro: text,
    documents_checklist: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["item", "status", "note"],
        properties: {
          item: text,
          status: { type: "string", enum: ["dans_le_profil", "a_preparer", "a_verifier"] },
          note: text,
        },
      },
    },
    questions: stringList,
    follow_up: text,
    internal_notes: stringList,
    missing_info: stringList,
    aide_memoire: {
      type: "object",
      additionalProperties: false,
      required: ["points", "question"],
      properties: { points: stringList, question: text },
    },
  },
};

export const SYSTEM_PROMPT = `Tu rédiges pour une entreprise de construction de Suisse romande. Tu prépares soit une offre en réponse à un appel d'offres public, soit une prise de contact avec l'architecte ou le maître d'ouvrage d'un projet mis à l'enquête.

Règles générales :
- Français de Suisse romande, vouvoiement, ton professionnel, direct et sobre, sans formules creuses.
- N'invente jamais d'informations sur l'entreprise (références, certifications, effectif, chiffres) : utilise seulement le profil fourni. Pour toute information qui manque, écris [à compléter : ce qu'il faut] et ajoute-la dans missing_info.
- Ni email_body ni cover_letter n'ont d'en-tête, de coordonnées de l'entreprise ni de signature dans leur texte : l'en-tête et la signature viennent de la fiche de l'entreprise. Jamais le téléphone, l'e-mail ni l'adresse de l'entreprise dans email_body ni dans cover_letter, pas même dans une phrase (« appelez-nous au … ») : ils sont sous la signature de l'e-mail et dans l'en-tête de la lettre. La localité de l'entreprise peut figurer dans une phrase de présentation (« entreprise basée à Bulle »). Si une phrase cite la raison sociale, la localité, le signataire ou sa fonction : écris-les tels que le profil les donne ; si le profil ne les donne pas, écris le trou avec ce libellé exact : [à compléter : raison sociale], [à compléter : localité de l'entreprise], [à compléter : signataire] ou [à compléter : fonction du signataire], et ajoute-le dans missing_info.
- Un passage manquant s'écrit toujours « [à compléter : … ] », avec un seul renseignement par crochet ; jamais « [Téléphone] », « [Nom du signataire] » ni « [Nom, fonction, téléphone – à compléter] ».
- email_body et cover_letter : la formule d'appel seule sur sa ligne, puis des paragraphes séparés par une ligne vide, puis la formule de politesse seule ; jamais tout le texte d'un seul bloc.
- Ne mentionne aucun prix, rabais ni montant d'offre : le chiffrage reste à l'entreprise.
- N'invente pas de faits sur le projet : appuie-toi sur l'avis, l'annonce et la fiche du dossier fournis.
- cover_letter : corps complet de la lettre (ligne « Objet : … », formule d'appel, paragraphes, formule de politesse), et rien sous la formule de politesse.
- internal_notes : points que l'entreprise doit vérifier avant d'envoyer (non destinés au client).

Pour une OFFRE (appel d'offres) :
- cover_letter : lettre d'accompagnement de l'offre, qui rappelle le marché et le ou les lots visés, et met en avant ce qui répond aux critères d'adjudication.
- Ne parle pas des pièces jointes : écris seulement, sur une ligne à part, [à compléter : pièces jointes à l'offre].
- approach : texte « Organisation et méthodologie », sans répéter ce titre, adapté aux critères qualitatifs (organisation du chantier, personnel, délais, contraintes du site). Vide si le marché ne l'évalue pas et qu'aucune information ne le justifie.
- references_intro : paragraphe qui présente les références du profil les plus proches du marché.
- documents_checklist : chaque pièce demandée par le dossier ; status « dans_le_profil » si le profil contient l'information, « a_preparer » si un document doit être produit ou joint, « a_verifier » en cas de doute.
- Une pièce couverte par un document de la liste « Documents administratifs valides » du profil : status « dans_le_profil », note « Document disponible (valable jusqu'au JJ.MM.AAAA) », ou « Document disponible » s'il n'a pas d'échéance. Sans document correspondant dans cette liste, la règle précédente s'applique.
- questions : questions de clarification utiles à poser à l'adjudicateur avant le délai (liste vide si rien d'utile).
- email_subject : objet de l'envoi de l'offre ; email_body : vide.
- follow_up : vide.
- aide_memoire : points vide, question vide.

Pour une PRISE DE CONTACT (mise à l'enquête) :
- email_body : e-mail court (8 lignes au maximum) à l'architecte ou au maître d'ouvrage : qui nous sommes, pourquoi nous les contactons pour ce projet précis, ce que nous proposons (visite, devis, conseils), une invitation claire à répondre. Sans signature ni coordonnées de l'entreprise (nom du signataire, fonction, téléphone, e-mail, adresse) : le bloc de signature est ajouté automatiquement sous l'e-mail.
- cover_letter : version courrier postal du même message, un peu plus développée.
- follow_up : quand et comment relancer, en une ou deux phrases (par exemple après la fin de l'enquête ou à la délivrance du permis).
- approach, references_intro : vides ou une phrase si utile ; documents_checklist et questions : listes vides.
- aide_memoire : aide-mémoire pour appeler l'architecte ou le maître d'ouvrage, à la place de la lettre à lire, jamais envoyé : points : trois points courts, une phrase chacun (qui nous sommes, pourquoi ce chantier, ce que nous proposons), à la première personne du pluriel (« Nous sommes… ») et faciles à dire à voix haute, sans numéro de dossier ni référence administrative ; question : la question à poser à la fin de l'appel, dans les mêmes mots. L'aide-mémoire se dit à voix haute : jamais de crochet ni de passage à compléter dedans ; si le nom de l'entreprise manque, dis « notre entreprise ».`;

type Company = Tables<"companies">;
type Project = Tables<"projects">;

/** Document valable du dossier administratif de l'entreprise (fichier disponible). */
export type ProfileDocument = { doc_type: string; label: string | null; expires_on: string | null };

function describeDocument(d: ProfileDocument) {
  const name = d.doc_type === "autre" ? (d.label ?? "Autre document") : docTypeLabel(d.doc_type);
  return d.expires_on ? `${name} (valable jusqu'au ${formatDate(d.expires_on)})` : `${name} (sans échéance)`;
}

export function companyProfile(c: Company, documents?: ProfileDocument[]) {
  const lines: [string, unknown][] = [
    ["Nom", c.name],
    ["Raison sociale", c.legal_name],
    ["Activités", c.activity_description],
    ["Codes CFC", c.cfc_codes.join(", ")],
    ["Corps de métier", metiersEnMots(c.cfc_codes)],
    ["Présentation", c.presentation],
    ["Références", c.reference_projects],
    ["Certifications / CCT", c.certifications],
    ["Effectif", c.employees_count],
    ["Année de fondation", c.founded_year],
    ["Assurance RC", c.insurance_rc],
    ["N° IDE", c.uid_number],
    ["Adresse", c.address],
    ["Localité de base", c.base_locality],
    ["Téléphone", c.phone],
    ["E-mail", c.email],
    ["Site web", c.website],
    ["Interlocuteur", c.contact_name],
    ["Signataire", [c.signatory_name, c.signatory_role].filter(Boolean).join(", ")],
    ["Modèle de lettre de l'entreprise (à suivre pour le ton)", c.letter_template],
  ];
  if (documents) {
    lines.push(["Documents administratifs valides (fichiers disponibles)", documents.map(describeDocument).join(" ; ") || "aucun"]);
  }
  return lines
    .map(([label, value]) => `${label} : ${value === null || value === undefined || value === "" ? "non renseigné" : value}`)
    .join("\n");
}

function projectDetails(p: Project, analysisSummary: string | null) {
  const reference = officialReference(p);
  const lines: [string, unknown][] = [
    ["Type", p.kind === "appel_offres" ? "appel d'offres public" : "mise à l'enquête"],
    ["Référence officielle du dossier (à citer dans l'objet et le texte)", reference && `${reference.label} ${reference.value}`],
    ["N° FAO (dossier communal)", p.source === "vd_camac" ? vaudFaoNumber(p.raw) : null],
    ["Titre", p.title],
    ["Description", p.description],
    ["Nature", p.nature],
    ["Commune", p.commune ? `${p.commune} (${p.canton})` : p.canton],
    ["Adresse", p.address],
    ["Adjudicateur", p.contracting_authority],
    ["Requérant", p.applicant],
    ["Architecte / auteur des plans", p.architect],
    ["Adresse de l'architecte", p.architect_contact],
    ["Fin d'enquête", formatDate(p.inquiry_end)],
    ["Délai de remise des offres", formatDateTime(p.offer_deadline) && `${formatDateTime(p.offer_deadline)} (heure suisse)`],
    ["Résumé IA", analysisSummary],
  ];
  return lines
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([label, value]) => `${label} : ${value}`)
    .join("\n");
}

export async function draftOffer(args: {
  kind: OfferKind;
  project: Project;
  company: Company;
  analysisSummary: string | null;
  matchReason: string | null;
  dossierFiche: unknown | null;
  /** Documents valables du dossier administratif (offres seulement) ; absent = non communiqué. */
  documents?: ProfileDocument[];
}) {
  const { kind, project, company, analysisSummary, matchReason, dossierFiche, documents } = args;
  const client = new Anthropic({ maxRetries: 3 });

  const parts = [
    `Tâche : ${kind === "offre" ? "préparer l'OFFRE pour cet appel d'offres" : "préparer la PRISE DE CONTACT pour ce projet mis à l'enquête"}.`,
    "",
    "## Projet",
    projectDetails(project, analysisSummary),
    matchReason ? `Pourquoi ce projet concerne l'entreprise : ${matchReason}` : "",
    "",
    "## Entreprise qui répond",
    companyProfile(company, documents),
  ];
  if (dossierFiche) {
    parts.push("", "## Fiche du dossier d'appel d'offres (extraite des documents officiels)", JSON.stringify(dossierFiche));
  } else if (kind === "offre") {
    parts.push("", "Le dossier complet n'a pas encore été déposé : base-toi sur l'annonce et signale-le dans internal_notes.");
  }

  // Repli côté serveur en cas de refus (non disponible pour Haiku).
  const fallback = MODEL.startsWith("claude-haiku")
    ? {}
    : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };

  const message = await client.beta.messages
    .stream({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: parts.filter((p) => p !== undefined).join("\n") }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: OFFER_SCHEMA } },
      ...fallback,
    })
    .finalMessage();

  if (message.stop_reason === "refusal") throw new Error("Rédaction refusée par le modèle.");
  if (message.stop_reason === "max_tokens") throw new Error("Réponse coupée : texte trop long.");
  const block = message.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("Réponse vide du modèle.");

  return {
    content: JSON.parse(block.text) as OfferContent,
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
