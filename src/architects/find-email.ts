import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchCheckedText } from "@/collectors/http";
import type { Database } from "@/lib/database.types";
import { isEmail } from "@/lib/validation";
import { fillDraftRecipients } from "./recipients";
import { isSafePublicUrl, isSafeToFetch } from "./safe-url";

// Modèle par défaut : Claude Sonnet 5.5 (recherche web). ARCHITECT_FINDER_MODEL permet d'en choisir un autre.
const MODEL = process.env.ARCHITECT_FINDER_MODEL || "claude-sonnet-5-5";

/** Une recherche par bureau tous les 90 jours au plus, même quand rien n'a été trouvé (pas de double facturation). */
export const RECHECK_DAYS = 90;

/** Après une recherche en échec (refus, réponse coupée, erreur du service), nouvel essai automatique 7 jours plus tard. */
export const RETRY_FAILED_DAYS = 7;

/** Recherche web non activée pour l'organisation : aucun bureau ne peut être cherché, le passage s'arrête. */
export class SearchUnavailableError extends Error {}

const MAX_TURNS = 3;

type Admin = SupabaseClient<Database>;

type Report = {
  email: string | null;
  website: string | null;
  source_url: string | null;
  confidence: "haute" | "moyenne" | "faible";
  note: string;
};

const nullableText = { anyOf: [{ type: "string" }, { type: "null" }] };

const REPORT_TOOL = {
  name: "report_contact",
  description:
    "Rapporte le résultat de la recherche. À appeler une seule fois, à la fin, même quand aucune adresse n'a été trouvée.",
  strict: true,
  input_schema: {
    type: "object" as const,
    additionalProperties: false,
    required: ["email", "website", "source_url", "confidence", "note"],
    properties: {
      email: { ...nullableText, description: "E-mail professionnel lu tel quel sur une page, sinon null." },
      website: { ...nullableText, description: "Page d'accueil officielle du bureau, sinon null." },
      source_url: { ...nullableText, description: "Adresse exacte de la page où l'e-mail figure en toutes lettres, sinon null." },
      confidence: { type: "string", enum: ["haute", "moyenne", "faible"] },
      note: { type: "string", description: "Une phrase : où l'adresse a été trouvée, ou pourquoi il n'y en a pas." },
    },
  },
};

const SYSTEM_PROMPT = `Tu cherches les coordonnées professionnelles officielles d'un bureau d'architecture ou d'un mandataire (auteur des plans d'un projet de construction) en Suisse. Une entreprise de construction souhaite le contacter au sujet d'un projet.

Règles :
- Fais au plus trois recherches web.
- N'accepte qu'une adresse e-mail publiée en toutes lettres sur le site officiel du bureau ou dans un annuaire professionnel (SIA, REG, local.ch, search.ch).
- Ne devine jamais une adresse et n'en construis aucune (pas de info@ supposé à partir du nom de domaine) : si tu ne l'as pas lue sur une page, email = null.
- source_url : l'adresse exacte de la page où l'e-mail figure.
- Préfère l'adresse générale du bureau (info@, contact@, bureau@) à une adresse nominative.
- Si le nom désigne une personne privée sans activité professionnelle (pas de bureau, pas de site), réponds email = null et website = null.
- Si plusieurs bureaux portent un nom proche, retiens celui dont l'adresse ou la localité correspond ; en cas de doute, confidence = faible.
- confidence : haute si l'e-mail figure sur le site du bureau, moyenne s'il vient d'un annuaire professionnel, faible en cas de doute.
- Termine toujours par un appel à report_contact, même si tu n'as rien trouvé.`;

/** Texte d'une page ramené à une forme simple pour y retrouver un e-mail (entités, « [at] », protection Cloudflare). */
function normalizePage(html: string) {
  const decoded = html.replace(/data-cfemail="([0-9a-f]+)"/gi, (_, hex: string) => ` ${decodeCfEmail(hex)} `);
  return decoded
    .toLowerCase()
    .replace(/&#0*64;|&#x0*40;|&commat;|%40/g, "@")
    .replace(/&#0*46;|&#x0*2e;|&period;/g, ".")
    .replace(/\s*[[(]\s*at\s*[\])]\s*/g, "@")
    .replace(/\s*[[(]\s*(?:dot|point)\s*[\])]\s*/g, ".")
    .replace(/\s*@\s*/g, "@");
}

function decodeCfEmail(hex: string) {
  const key = parseInt(hex.slice(0, 2), 16);
  let email = "";
  for (let i = 2; i + 1 < hex.length; i += 2) email += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return email;
}

/** L'e-mail figure-t-il vraiment sur la page indiquée par le modèle ? */
async function pageMentions(sourceUrl: string | null, email: string) {
  if (!isSafePublicUrl(sourceUrl)) return false;
  try {
    return normalizePage(await fetchCheckedText(sourceUrl, isSafeToFetch)).includes(email);
  } catch {
    return false;
  }
}

function apiError(e: unknown): never {
  if (e instanceof Anthropic.APIError) {
    if (e.status === 400 && /web.?search/i.test(e.message)) {
      throw new SearchUnavailableError("Recherche web non activée pour l'organisation Anthropic.");
    }
    throw new Error(`Erreur du service d'IA (${e.status ?? "réseau"}) : réessayez.`);
  }
  throw e;
}

/** Demande au modèle, avec la recherche web, le contact officiel du bureau. */
async function searchContact(prompt: string) {
  const client = new Anthropic({ maxRetries: 3 });
  // Repli côté serveur en cas de refus (non disponible pour Haiku).
  const fallback = MODEL.startsWith("claude-haiku")
    ? {}
    : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
  let searches = 0;
  const usage = { input: 0, output: 0 };
  let nudged = false;
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    // Pas de format JSON imposé (incompatible avec les citations de la recherche web) : outil strict report_contact.
    // Choix d'outil « auto » : Sonnet 5.5 refuse un appel d'outil forcé.
    const message = await client.beta.messages
      .create({
        model: MODEL,
        max_tokens: 4000,
        system: SYSTEM_PROMPT,
        messages,
        tools: [
          { type: "web_search_20260209", name: "web_search", max_uses: 3, user_location: { type: "approximate", country: "CH" } },
          REPORT_TOOL,
        ],
        output_config: { effort: "low" },
        ...fallback,
      })
      .catch(apiError);
    searches += message.usage.server_tool_use?.web_search_requests ?? 0;
    usage.input +=
      message.usage.input_tokens + (message.usage.cache_read_input_tokens ?? 0) + (message.usage.cache_creation_input_tokens ?? 0);
    usage.output += message.usage.output_tokens;

    if (message.stop_reason === "refusal") throw new Error("Recherche refusée par le modèle.");
    // Un appel coupé par max_tokens peut sembler complet : on ne s'y fie pas.
    if (message.stop_reason === "max_tokens") throw new Error("Réponse coupée : recherche trop longue.");
    const call = message.content.find((b) => b.type === "tool_use" && b.name === "report_contact");
    if (call && call.type === "tool_use") return { report: call.input as Report, searches, usage, model: message.model };

    messages.push({ role: "assistant", content: message.content });
    // Recherche interrompue côté serveur : on renvoie la conversation telle quelle pour qu'elle reprenne.
    if (message.stop_reason === "pause_turn") continue;
    if (nudged) break;
    nudged = true;
    messages.push({ role: "user", content: "Appelez report_contact avec votre résultat." });
  }
  throw new Error("Le modèle n'a pas rendu de résultat.");
}

/**
 * Cherche l'e-mail professionnel officiel d'un architecte et l'enregistre sur sa fiche, avec la page source.
 * L'e-mail n'est retenu que s'il figure réellement sur la page source (relue ici) et que la confiance n'est pas faible.
 * Sans `force`, un bureau vérifié depuis moins de 90 jours n'est pas recherché à nouveau.
 */
export async function findArchitectEmail(admin: Admin, architectId: string, { force = false } = {}) {
  const { data: architect, error } = await admin
    .from("architects")
    .select("id, name, address, email, website, email_checked_at")
    .eq("id", architectId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!architect) throw new Error("Architecte introuvable.");

  const recent =
    architect.email_checked_at && Date.now() - new Date(architect.email_checked_at).getTime() < RECHECK_DAYS * 86_400_000;
  if (recent && !force) return { skipped: "Recherche déjà faite il y a moins de 90 jours.", found: false, searches: 0, filled: 0 };
  if (!process.env.ANTHROPIC_API_KEY) return { skipped: "Clé API Anthropic manquante.", found: false, searches: 0, filled: 0 };

  const { data: projects } = await admin.from("projects").select("canton, commune").eq("architect_id", architectId).limit(20);
  const cantons = [...new Set((projects ?? []).map((p) => p.canton))];
  const prompt = [
    `Bureau : ${architect.name}`,
    `Adresse ou localité : ${architect.address ?? "inconnue"}`,
    cantons.length > 0 ? `Projets dans le canton de : ${cantons.join(", ")}` : "",
    "Pays : Suisse",
    "Trouvez l'adresse e-mail professionnelle officielle et le site web de ce bureau.",
  ]
    .filter(Boolean)
    .join("\n");

  let search: Awaited<ReturnType<typeof searchContact>>;
  try {
    search = await searchContact(prompt);
  } catch (e) {
    // Échec noté sur la fiche : le passage du matin ne relance pas chaque jour une recherche payante vouée à l'échec.
    if (!(e instanceof SearchUnavailableError)) {
      await admin.from("architects").update({ email_search_failed_at: new Date().toISOString() }).eq("id", architectId);
    }
    throw e;
  }
  const { report, searches, usage, model } = search;

  const candidate = report.email?.trim().toLowerCase() || null;
  const email =
    candidate && isEmail(candidate) && report.confidence !== "faible" && (await pageMentions(report.source_url, candidate))
      ? candidate
      : null;
  const website = isSafePublicUrl(report.website) ? report.website : null;

  const { error: updateError } = await admin
    .from("architects")
    .update({
      email_checked_at: new Date().toISOString(),
      email_search_failed_at: null,
      // Un e-mail déjà connu n'est remplacé que par un e-mail vérifié.
      ...(email
        ? { email, email_source_url: report.source_url, email_confidence: report.confidence }
        : architect.email
          ? {}
          : { email_source_url: null, email_confidence: null }),
      ...(website && (force || !architect.website) ? { website } : {}),
    })
    .eq("id", architectId);
  if (updateError) throw new Error("Enregistrement de la recherche impossible.");

  // Le passage du matin (sans force) : seulement les lettres jamais écrites depuis leur rédaction ; le bouton « Chercher
  // l'e-mail » (force, un geste du patron) : comme avant.
  const filled = email ? await fillDraftRecipients(admin, architectId, { matin: !force }) : 0;
  return { found: email !== null, email, searches, filled, note: report.note.slice(0, 300), model, usage };
}
