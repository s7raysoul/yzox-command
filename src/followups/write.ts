import Anthropic from "@anthropic-ai/sdk";
import type { Tables } from "@/lib/database.types";
import { formatDate } from "@/lib/format";
import { officialReference, vaudFaoNumber } from "@/lib/references";
import type { OfferContent, OfferKind } from "@/offers/draft";
import { outgoingEmail } from "@/offers/emails";
import { chantierEcrit } from "@/quotes/chantier-ecrit";
import { FOLLOWUP_MODEL, type FollowUpReason } from "./config";

const FOLLOW_UP_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["subject", "body"],
  properties: { subject: { type: "string" }, body: { type: "string" } },
};

const SYSTEM_PROMPT = `Tu rédiges une relance par e-mail pour une entreprise de construction de Suisse romande, à la suite d'une première prise de contact avec l'architecte ou le maître d'ouvrage d'un projet.

Règles :
- Français de Suisse romande, vouvoiement, ton cordial, professionnel et sobre, sans insistance ni formule creuse.
- body : 5 à 7 lignes au total, formule d'appel (« Madame, Monsieur, ») et formule de politesse comprises, sans signature : elle est ajoutée automatiquement.
- Rappelle le premier e-mail (sa date et son objet) et cite la référence officielle du dossier quand elle est fournie (par exemple « N° CAMAC 123456 »).
- N'invente rien : ni fait sur le projet, ni information sur l'entreprise (références, effectif, délais), ni nom de personne. Aucun prix, rabais ni montant.
- N'indique ni téléphone ni adresse e-mail, et pas de texte entre crochets : les coordonnées figurent dans la signature.
- Relance « sans réponse » : demande simplement si le projet est d'actualité et propose un échange, une visite ou un devis.
- Relance « permis délivré » : félicite pour la délivrance du permis de construire (avec sa date si elle est fournie) et propose d'établir un devis ou de passer sur place dès maintenant.
- subject : reprends exactement l'objet demandé.`;

/** Appel commun au modèle : renseignements non vides en « libellé : valeur », réponse { subject, body } sans signature. */
async function askModel(system: string, lines: [string, unknown][], subject: string) {
  const prompt = lines
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([label, value]) => `${label} : ${value}`)
    .join("\n");

  // Repli côté serveur en cas de refus (non disponible pour Haiku).
  const fallback = FOLLOWUP_MODEL.startsWith("claude-haiku")
    ? {}
    : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };

  const message = await new Anthropic({ maxRetries: 3 }).beta.messages
    .create({
      model: FOLLOWUP_MODEL,
      max_tokens: 4000,
      system,
      messages: [{ role: "user", content: prompt }],
      output_config: { effort: "low", format: { type: "json_schema", schema: FOLLOW_UP_SCHEMA } },
      ...fallback,
    })
    .catch((e: unknown) => {
      throw e instanceof Anthropic.APIError ? new Error(`Erreur du service d'IA (${e.status ?? "réseau"}) : réessayez.`) : e;
    });

  if (message.stop_reason === "refusal") throw new Error("Relance refusée par le modèle.");
  if (message.stop_reason === "max_tokens") throw new Error("Réponse coupée : relance trop longue.");
  const block = message.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("Réponse vide du modèle.");
  const result = JSON.parse(block.text) as { subject: string; body: string };
  const body = result.body.trim();
  if (!body) throw new Error("Relance vide.");

  return { subject: result.subject.trim().slice(0, 300) || subject, body, model: message.model };
}

type Draft = { kind: string; content: unknown; sent_at: string | null };

const REASONS: Record<FollowUpReason, string> = {
  sans_reponse: "premier e-mail resté sans réponse",
  permis_delivre: "le permis de construire vient d'être délivré",
};

/** Objet attendu : « Re : » + l'objet du premier e-mail, ou « Permis délivré — » + la référence du dossier. */
function expectedSubject(reason: FollowUpReason, originalSubject: string | null, reference: string | null, title: string) {
  if (reason === "permis_delivre") return `Permis délivré — ${reference ?? title}`;
  return originalSubject ? `Re : ${originalSubject}` : `Relance — ${reference ?? title}`;
}

/** Rédige une relance courte (sans signature) pour un envoi resté sans réponse ou un permis délivré. */
export async function writeFollowUp({
  reason,
  draft,
  project,
  company,
}: {
  reason: FollowUpReason;
  draft: Draft;
  project: Tables<"projects">;
  company: Tables<"companies">;
}) {
  const content = draft.content as OfferContent;
  const original = outgoingEmail(draft.kind as OfferKind, content, project, company);
  const ref = officialReference(project);
  const reference = ref ? `${ref.label} ${ref.value}` : null;
  const title = (project.title ?? project.description ?? "votre projet").slice(0, 120);
  const subject = expectedSubject(reason, original?.subject ?? null, reference, title);

  const lines: [string, unknown][] = [
    ["Motif de la relance", REASONS[reason]],
    ["Objet à utiliser", subject],
    ["Premier e-mail envoyé le", formatDate(draft.sent_at)],
    ["Objet du premier e-mail", original?.subject],
    ["Texte du premier e-mail", content.email_body?.slice(0, 3000)],
    ["Référence officielle du dossier (à citer)", reference],
    ["N° FAO (dossier communal)", project.source === "vd_camac" ? vaudFaoNumber(project.raw) : null],
    ["Projet", title],
    ["Commune", project.commune],
    ["Décision communale", reason === "permis_delivre" ? project.decision : null],
    ["Date de la décision", reason === "permis_delivre" ? formatDate(project.decision_on) : null],
    ["Entreprise", company.legal_name ?? company.name],
    ["Activités de l'entreprise", company.activity_description],
  ];
  return askModel(SYSTEM_PROMPT, lines, subject);
}

const QUOTE_SYSTEM_PROMPT = `Tu rédiges une relance par e-mail pour une entreprise de construction de Suisse romande, à la suite d'un devis envoyé à un client privé, resté sans réponse.

Règles :
- Français de Suisse romande, vouvoiement, ton cordial, poli et sobre, sans insistance ni formule creuse.
- body : 4 à 6 lignes au total, formule d'appel et formule de politesse comprises, sans signature : elle est ajoutée automatiquement.
- Formule d'appel : « Madame, Monsieur, », ou le nom du client quand il indique clairement la civilité (« M. Dupont » donne « Monsieur Dupont, ») ; ne devine jamais une civilité.
- Rappelle le devis (sa date d'envoi et le chantier), demande simplement si le client a pu en prendre connaissance et propose de répondre à ses questions ou de l'adapter.
- N'invente rien : ni fait sur le chantier, ni information sur l'entreprise, ni nom de personne. Aucun montant, prix, rabais ni délai.
- N'indique ni téléphone ni adresse e-mail, et pas de texte entre crochets : les coordonnées figurent dans la signature.
- subject : reprends exactement l'objet demandé.`;

type SentQuote = { title: string; client_name: string | null; sent_at: string | null; sent_channel: string | null; sent_subject: string | null };

/** Rédige une relance courte (sans signature) pour un devis sur plans envoyé au client et resté sans réponse. */
export async function writeQuoteFollowUp({ quote, company }: { quote: SentQuote; company: Tables<"companies"> }) {
  // Sans chantier indiqué (le titre ne redit que le client), le client ne le relit pas comme « chantier » (point A).
  const chantier = chantierEcrit(quote.title, quote.client_name)?.slice(0, 120) ?? null;
  const subject = quote.sent_subject ? `Re : ${quote.sent_subject}` : chantier ? `Relance — devis ${chantier}` : "Relance — votre devis";
  return askModel(
    QUOTE_SYSTEM_PROMPT,
    [
      ["Objet à utiliser", subject],
      // Devis remis en main propre : la relance ne parle pas d'un envoi.
      [quote.sent_channel === "main_propre" ? "Devis remis en main propre le" : "Devis envoyé le", formatDate(quote.sent_at)],
      ["Chantier", chantier],
      ["Client", quote.client_name],
      ["Entreprise", company.legal_name ?? company.name],
      ["Activités de l'entreprise", company.activity_description],
    ],
    subject,
  );
}
