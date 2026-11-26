import Anthropic from "@anthropic-ai/sdk";
import { consigneLecture, DEMANDE_LECTURE, SCHEMA_LECTURE, type Jetons } from "./lecture-facture";

// L'appel à l'IA pour lire une facture déposée (lecture-facture.ts pour la consigne et tous les contrôles). Le fichier part
// en base64 dans la requête (rien n'est déposé chez le service d'IA, rien à y supprimer) ; sortie structurée
// (output_config.format). Aucun import de Next : appelé par une tâche de fond et par la sonde payante
// (scripts/essai-lecture-factures.ts).

/**
 * Le modèle par défaut : Claude Haiku 5.5 (essai payant du 26.11.2026 sur 21 factures vérifiées : aussi juste que Sonnet et
 * Opus, environ 0,002 dollar par facture à l'effort « low », plus stable qu'à « medium »). FACTURE_MODEL permet d'en choisir un autre.
 */
export const FACTURE_MODEL = process.env.FACTURE_MODEL || "claude-haiku-5-5";

/** Ce que l'IA sait lire : PDF et photos (JPEG, PNG, WebP). Le HEIC des iPhone ne l'est pas : à convertir avant. */
export type FichierFacture = { mediaType: "application/pdf" | "image/jpeg" | "image/png" | "image/webp"; data: Uint8Array };

/** Une photo envoyée à l'IA pèse 10 Mo au plus une fois en base64 (soit environ 7,5 Mo de fichier). */
export const PHOTO_MAX_OCTETS = Math.floor((10 * 1024 * 1024 * 3) / 4);

export type Effort = "low" | "medium" | "high";

/** La requête entière, sans max_tokens (aussi pour compter ses jetons, count_tokens, sans rien payer). */
export function requeteLecture({ modele, fichier, acheteurs, effort }: { modele: string; fichier: FichierFacture; acheteurs: readonly string[]; effort: Effort }) {
  const data = Buffer.from(fichier.data).toString("base64");
  const bloc: Anthropic.Beta.BetaContentBlockParam =
    fichier.mediaType === "application/pdf"
      ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
      : { type: "image", source: { type: "base64", media_type: fichier.mediaType, data } };
  return {
    model: modele,
    system: [{ type: "text" as const, text: consigneLecture(acheteurs) }],
    messages: [{ role: "user" as const, content: [bloc, { type: "text" as const, text: DEMANDE_LECTURE }] }],
    output_config: { effort, format: { type: "json_schema" as const, schema: SCHEMA_LECTURE as unknown as Record<string, unknown> } },
  };
}

export type LectureBrute = { brut: unknown; model: string; stopReason: string | null; usage: Jetons; dureeMs: number };

/**
 * Lit un document : rend le JSON de la sortie structurée, avant tout contrôle (lireReponseIA puis fabriquerEntree), avec les
 * jetons comptés par le service. Une réponse refusée, coupée (max_tokens) ou illisible revient avec brut = null et son
 * stopReason : ses jetons ont coûté, ils sont rendus quand même.
 */
export async function lireFactureIA(
  { modele = FACTURE_MODEL, fichier, acheteurs, effort = "low", maxTokens = 32000, repli = true }: {
    modele?: string;
    fichier: FichierFacture;
    acheteurs: readonly string[];
    effort?: Effort;
    maxTokens?: number;
    /** Repli côté serveur sur un refus (pas pour Haiku) ; la sonde l'éteint pour comparer les modèles. */
    repli?: boolean;
  },
  { client = new Anthropic({ maxRetries: 2 }), signal }: { client?: Anthropic; signal?: AbortSignal } = {},
): Promise<LectureBrute> {
  const fallback =
    repli && !modele.startsWith("claude-haiku") ? { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const } : {};
  const debut = Date.now();
  const message = await client.beta.messages
    .stream({ ...requeteLecture({ modele, fichier, acheteurs, effort }), max_tokens: maxTokens, ...fallback }, { signal })
    .finalMessage();
  const u = message.usage;
  const usage = { input: u.input_tokens, output: u.output_tokens, cacheEcrit: u.cache_creation_input_tokens ?? 0, cacheLu: u.cache_read_input_tokens ?? 0 };
  let brut: unknown = null;
  if (message.stop_reason !== "refusal" && message.stop_reason !== "max_tokens") {
    // Avec le repli côté serveur, la réponse valable suit le dernier bloc « fallback ».
    const dernierRepli = message.content.map((b) => b.type as string).lastIndexOf("fallback");
    const bloc = message.content.slice(dernierRepli + 1).find((b) => b.type === "text");
    if (bloc && bloc.type === "text") {
      try {
        brut = JSON.parse(bloc.text);
      } catch {
        brut = null;
      }
    }
  }
  return { brut, model: message.model, stopReason: message.stop_reason ?? null, usage, dureeMs: Date.now() - debut };
}
