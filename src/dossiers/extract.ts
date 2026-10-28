import Anthropic from "@anthropic-ai/sdk";
import type { DossierDocument } from "./files";
import { DOSSIER_SCHEMA, type DossierExtraction } from "./schema";

// Modèle par défaut : Claude Opus 5.5 (lecture de longs documents). DOSSIER_MODEL permet d'en choisir un autre.
export const DOSSIER_MODEL = process.env.DOSSIER_MODEL || "claude-opus-5-5";
// Une requête accepte au plus 32 Mo ; le PDF encodé en base64 grossit d'un tiers.
const GROUP_BYTES = 18 * 1024 * 1024;

export type CompanyProfile = { name: string; activity_description: string | null; cfc_codes: string[] };
export type ProjectContext = { title: string | null; canton: string; commune: string | null };

const SYSTEM_PROMPT = `Tu assistes un groupe d'entreprises de construction de Suisse romande. Tu lis le dossier d'un appel d'offres public et tu en tires une fiche pratique : elle doit permettre de décider s'il faut répondre et de préparer l'offre, sans que personne n'ait à ouvrir les documents.

Règles :
- Tout en français, en phrases courtes et concrètes.
- N'invente rien : si une information ne figure pas dans les documents, laisse le champ vide ou la liste vide.
- Dates au format AAAA-MM-JJ, avec l'heure si elle est indiquée.
- key_dates : délai pour les questions, visite des lieux (mandatory = true si elle est obligatoire), remise des offres, ouverture des offres, début et fin des travaux, durée de validité de l'offre…
- award_criteria : chaque critère avec sa pondération exacte (ex. « 50 % ») et ses sous-critères dans details.
- attention_points : tout ce qui peut faire perdre le marché ou coûter cher (motifs d'exclusion, pénalités, sous-traitance limitée, variantes interdites, prix fermes, délais serrés, références exigées…).
- offer_checklist : les actions concrètes pour déposer une offre complète, dans l'ordre.
- key_quantities : les principales quantités ou positions (ex. « 1 200 m² de plâtrerie »).
- trades : codes CFC des travaux couverts par ce marché.
- company_fit : pour chaque entreprise du groupe listée, dis si ce marché lui correspond (forte, moyenne ou faible) et pourquoi, en une phrase.
- summary : 4 à 6 phrases qui disent ce qui est demandé, où, quand, pour qui, et l'essentiel à retenir.`;

type Usage = { input: number; output: number };

function contextText(project: ProjectContext, companies: CompanyProfile[]) {
  const companyLines = companies.map(
    (c) => `- ${c.name} : ${c.activity_description ?? "activité non décrite"} (CFC ${c.cfc_codes.join(", ") || "—"})`,
  );
  return [
    `Projet : ${project.title ?? "sans titre"} (${[project.commune, project.canton].filter(Boolean).join(", ")})`,
    "",
    "Entreprises du groupe :",
    ...companyLines,
  ].join("\n");
}

function documentBlocks(documents: DossierDocument[]): Anthropic.Beta.BetaContentBlockParam[] {
  return documents.map((doc) =>
    doc.kind === "pdf"
      ? {
          type: "document",
          title: doc.name,
          source: { type: "base64", media_type: "application/pdf", data: doc.data.toString("base64") },
        }
      : { type: "document", title: doc.name, source: { type: "text", media_type: "text/plain", data: doc.text } },
  );
}

function documentBytes(doc: DossierDocument) {
  return doc.kind === "pdf" ? doc.data.length : doc.text.length;
}

/** Regroupe les documents pour rester sous la taille maximale d'une requête. */
function groupDocuments(documents: DossierDocument[]) {
  const groups: DossierDocument[][] = [];
  let current: DossierDocument[] = [];
  let size = 0;
  for (const doc of documents) {
    const bytes = documentBytes(doc);
    if (current.length > 0 && size + bytes > GROUP_BYTES) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(doc);
    size += bytes;
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

async function requestExtraction(client: Anthropic, content: Anthropic.Beta.BetaContentBlockParam[], usage: Usage) {
  // Repli côté serveur en cas de refus (non disponible pour Haiku).
  const fallback = DOSSIER_MODEL.startsWith("claude-haiku")
    ? {}
    : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };

  // Streaming : un long dossier peut prendre plusieurs minutes.
  const message = await client.beta.messages
    .stream({
      model: DOSSIER_MODEL,
      max_tokens: 16000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content }],
      output_config: { effort: "medium", format: { type: "json_schema", schema: DOSSIER_SCHEMA } },
      ...fallback,
    })
    .finalMessage();

  usage.input +=
    message.usage.input_tokens + (message.usage.cache_creation_input_tokens ?? 0) + (message.usage.cache_read_input_tokens ?? 0);
  usage.output += message.usage.output_tokens;

  if (message.stop_reason === "refusal") throw new Error("Lecture du dossier refusée par le modèle.");
  if (message.stop_reason === "max_tokens") throw new Error("Fiche trop longue : réponse coupée.");
  const block = message.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("Réponse vide du modèle.");
  return { extraction: JSON.parse(block.text) as DossierExtraction, model: message.model };
}

/** Lit tout le dossier et produit une fiche unique (en plusieurs passes si le dossier est volumineux). */
export async function extractDossier(
  documents: DossierDocument[],
  project: ProjectContext,
  companies: CompanyProfile[],
) {
  const client = new Anthropic({ maxRetries: 3, timeout: 15 * 60 * 1000 });
  const usage: Usage = { input: 0, output: 0 };
  const context = contextText(project, companies);
  const groups = groupDocuments(documents);

  if (groups.length === 1) {
    const result = await requestExtraction(
      client,
      [...documentBlocks(groups[0]), { type: "text", text: `${context}\n\nÉtablis la fiche de ce dossier d'appel d'offres.` }],
      usage,
    );
    return { ...result, usage };
  }

  // Dossier volumineux : une fiche partielle par groupe de documents, puis une fusion.
  const partials: DossierExtraction[] = [];
  for (const [i, group] of groups.entries()) {
    const result = await requestExtraction(
      client,
      [
        ...documentBlocks(group),
        {
          type: "text",
          text: `${context}\n\nCes documents sont la partie ${i + 1} sur ${groups.length} du dossier. Établis la fiche à partir de cette partie uniquement.`,
        },
      ],
      usage,
    );
    partials.push(result.extraction);
  }
  const merged = await requestExtraction(
    client,
    [
      {
        type: "text",
        text: `${context}\n\nVoici ${partials.length} fiches partielles du même dossier d'appel d'offres, établies chacune sur une partie des documents. Fusionne-les en une seule fiche complète, sans doublons ; en cas de contradiction, garde l'information la plus précise et signale-la dans attention_points.\n\n${JSON.stringify(partials)}`,
      },
    ],
    usage,
  );
  return { ...merged, usage };
}
