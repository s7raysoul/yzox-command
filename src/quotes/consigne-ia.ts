import Anthropic from "@anthropic-ai/sdk";
import type { PriceItem } from "@/estimates/library";
import { IA_NE_REPOND_PAS, messageDeLaConsigne, REGLES_CONSIGNE, SCHEMA_CONSIGNE, texteDeLaBibliotheque, type Intention, type Portee, type SuiteDeConsigne } from "./consigne";
import type { QuotePosition } from "./positions";
import { QUOTE_MODEL } from "./read";

// L'appel à l'IA d'une consigne sur un devis (consigne.ts) : le même modèle que la lecture des plans (QUOTE_MODEL),
// sortie structurée (output_config.format, sans préremplissage), repli côté serveur en cas de refus. Appelé seulement par la
// tâche de fond (consigne-tache.ts) : jamais par une action, coupée par l'hébergeur vers 26 secondes. Aucun import de Next.

/** Ce que rend l'IA, avant tout contrôle (consigne.ts, lireLaReponse), et ce qu'elle a coûté. */
export type ReponseDeLIA = { brut: unknown; model: string; stopReason?: string | null; usage: { input: number; output: number; cacheLu: number; cacheEcrit: number } };

export type DemandeALIA = {
  entreprise: { name: string; cfc_codes: string[]; activity_description: string | null };
  positions: readonly QuotePosition[];
  articles: readonly PriceItem[];
  consigne: string;
  suite?: SuiteDeConsigne | null;
  /** Tout le devis (absente), un poste, ou ajout seulement (tâches d'avant). */
  portee?: Portee;
  /** L'entrée « Ajouter avec l'IA » : une indication dans le message, jamais une limite. */
  intention?: Intention | null;
  /** Heure limite (ms) : l'appel est coupé avant l'arrêt de la tâche de fond. */
  deadline: number;
  /**
   * Plafond de jetons écrits (réflexion comprise) ; absent : 64 000, comme dans l'application. Seul l'essai payant
   * (scripts/essai-consigne-reel.ts) le baisse, pour borner d'avance le coût d'un appel.
   */
  maxTokens?: number;
};

/**
 * La réflexion selon le modèle : Opus 5.5, Fable et les modèles récents réfléchissent d'office (le paramètre est omis : la
 * désactiver serait refusé) ; Opus 4.6 à 4.8 et Sonnet 4.6 ne réfléchissent que si on le demande. La profondeur se règle par
 * l'effort (« high », comme la lecture des plans).
 */
export function reglageDeLaReflexion(model: string): { thinking?: { type: "adaptive" } } {
  return /^claude-(opus-4-[678]|sonnet-4-6)/.test(model) ? { thinking: { type: "adaptive" } } : {};
}

/** Repli côté serveur en cas de refus (non disponible pour Haiku), comme la lecture des plans. */
function repli(model: string) {
  return model.startsWith("claude-haiku") ? {} : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };
}

/** La requête entière (aussi pour compter ses jetons, count_tokens, sans rien payer). */
export function requeteDeLaConsigne(d: Omit<DemandeALIA, "deadline" | "maxTokens">, model = QUOTE_MODEL) {
  return {
    model,
    system: [
      { type: "text" as const, text: REGLES_CONSIGNE },
      // La bibliothèque est la même d'une consigne à l'autre de l'entreprise : mise en cache (le patron en donne souvent
      // plusieurs de suite sur un devis).
      { type: "text" as const, text: texteDeLaBibliotheque(d.articles), cache_control: { type: "ephemeral" as const } },
    ],
    messages: [{ role: "user" as const, content: messageDeLaConsigne(d) }],
    output_config: { effort: "high" as const, format: { type: "json_schema" as const, schema: SCHEMA_CONSIGNE as unknown as Record<string, unknown> } },
  };
}

export { IA_NE_REPOND_PAS };
/** Le service a refusé la requête elle-même (400) : réessayer peut suffire, sinon l'administrateur regarde le journal. */
export const IA_REQUETE_REFUSEE = "L'IA n'a pas pu traiter cette demande. Votre demande est gardée : réessayez, et prévenez l'administrateur si cela revient.";
export const IA_CREDIT_EPUISE = "Service d'IA indisponible (crédit épuisé) : prévenez l'administrateur.";

/**
 * La phrase pour le patron d'une erreur du service d'IA : jamais de code à l'écran ; le code et le message du service restent
 * au journal du serveur (celui de la tâche de fond).
 */
export function erreurDuService(e: { status?: number | null; message?: string }) {
  const t = e.message ?? "";
  console.error("Consigne : erreur du service d'IA", { status: e.status ?? "réseau", message: t.slice(0, 300) });
  if (/credit balance/i.test(t)) return new Error(IA_CREDIT_EPUISE);
  if (e.status === 400) return new Error(IA_REQUETE_REFUSEE);
  return new Error(IA_NE_REPOND_PAS);
}

export const CONSIGNE_REFUSEE = "L'IA a refusé cette demande : reformulez-la, puis réessayez.";
export const REPONSE_TROP_LONGUE = "Réponse trop longue de l'IA : donnez une demande plus courte, ou en plusieurs fois.";
export const CONSIGNE_TROP_LONGUE_A_TRAITER = "La proposition a pris trop de temps : réessayez, si possible avec une demande plus courte.";

/**
 * Demande la proposition à l'IA. Rend la réponse brute (le JSON de la sortie structurée) ; lève avec une phrase pour le
 * patron sur un refus, une réponse coupée (max_tokens), vide ou illisible, une erreur du service ou un délai dépassé.
 */
export async function demanderALIA(d: DemandeALIA, { client = new Anthropic({ maxRetries: 2 }) }: { client?: Anthropic } = {}): Promise<ReponseDeLIA> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(0, d.deadline - Date.now()));
  const requete = requeteDeLaConsigne(d);
  try {
    // En flux : une proposition sur un grand devis peut écrire plusieurs milliers de jetons.
    const message = await client.beta.messages
      .stream(
        { ...requete, max_tokens: d.maxTokens ?? 64000, ...reglageDeLaReflexion(requete.model), ...repli(requete.model) },
        { signal: controller.signal, timeout: Math.max(1000, d.deadline - Date.now()) },
      )
      .finalMessage();
    if (message.stop_reason === "refusal") throw new Error(CONSIGNE_REFUSEE);
    if (message.stop_reason === "max_tokens") throw new Error(REPONSE_TROP_LONGUE);
    // Avec le repli côté serveur, la réponse valable suit le dernier bloc « fallback ».
    const dernierRepli = message.content.map((b) => b.type as string).lastIndexOf("fallback");
    const bloc = message.content.slice(dernierRepli + 1).find((b) => b.type === "text");
    if (!bloc || bloc.type !== "text") throw new Error("Réponse vide de l'IA : réessayez.");
    let brut: unknown;
    try {
      brut = JSON.parse(bloc.text);
    } catch {
      throw new Error("Réponse illisible de l'IA : réessayez.");
    }
    const u = message.usage;
    return {
      brut,
      model: message.model,
      stopReason: message.stop_reason,
      usage: { input: u.input_tokens, output: u.output_tokens, cacheLu: u.cache_read_input_tokens ?? 0, cacheEcrit: u.cache_creation_input_tokens ?? 0 },
    };
  } catch (e) {
    if (controller.signal.aborted) throw new Error(CONSIGNE_TROP_LONGUE_A_TRAITER);
    throw e instanceof Anthropic.APIError ? erreurDuService(e) : e;
  } finally {
    clearTimeout(timer);
  }
}
