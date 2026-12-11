import Anthropic from "@anthropic-ai/sdk";
import type { Effort, FichierFacture, LectureBrute } from "@/achats/lecture-facture-ia";
import { consigneDevis, DEMANDE_DEVIS, SCHEMA_DEVIS } from "./lecture-devis";

// L'appel à l'IA pour lire un devis reçu (lecture-devis.ts pour la consigne et tous les contrôles), de la même façon que la
// lecture des factures (src/achats/lecture-facture-ia.ts) : le fichier part en base64 dans la requête (rien n'est déposé chez
// le service d'IA, rien à y supprimer), sortie structurée. Aucun import de Next : appelé par une tâche de fond.
// Deux essais payants le 11.12.2026 (les quatre devis remis par le patron, Haiku 5.5, effort « low ») : 0,017 puis
// 0,023 dollar ; tous les totaux justes, une seconde lecture une fois (une entreprise non lue). Sonnet n'a pas servi.

/** Première lecture : Claude Haiku 5.5 (celui des factures). DEVIS_RECU_MODEL permet d'en choisir un autre. */
export const DEVIS_RECU_MODEL = process.env.DEVIS_RECU_MODEL || "claude-haiku-5-5";
/** Seconde lecture, quand la première ne tombe pas juste : Claude Sonnet 5.5. */
export const DEVIS_RECU_MODEL_RELECTURE = process.env.DEVIS_RECU_MODEL_RELECTURE || "claude-sonnet-5-5";

/** Les formats lus : PDF et photos (JPEG, PNG, WebP), comme les factures. */
export type FichierDevis = FichierFacture;

/** Le texte d'une tranche de pages (tranches.ts) : lu à la place du fichier quand le devis est trop long pour une lecture. */
export type TexteDeTranche = { texte: string; demande: string };

/** La requête entière, sans max_tokens (aussi pour compter ses jetons sans rien payer) : le fichier, ou le texte d'une tranche. */
export function requeteDevis({ modele, fichier, tranche, groupe, effort }: { modele: string; fichier?: FichierDevis; tranche?: TexteDeTranche; groupe: readonly string[]; effort: Effort }) {
  let contenu: Anthropic.Beta.BetaContentBlockParam[];
  if (tranche) {
    contenu = [{ type: "text", text: tranche.texte }, { type: "text", text: tranche.demande }];
  } else {
    if (!fichier) throw new Error("Ni fichier ni tranche à lire.");
    const data = Buffer.from(fichier.data).toString("base64");
    const bloc: Anthropic.Beta.BetaContentBlockParam =
      fichier.mediaType === "application/pdf"
        ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
        : { type: "image", source: { type: "base64", media_type: fichier.mediaType, data } };
    contenu = [bloc, { type: "text", text: DEMANDE_DEVIS }];
  }
  return {
    model: modele,
    system: [{ type: "text" as const, text: consigneDevis(groupe) }],
    messages: [{ role: "user" as const, content: contenu }],
    output_config: { effort, format: { type: "json_schema" as const, schema: SCHEMA_DEVIS as unknown as Record<string, unknown> } },
  };
}

/**
 * Lit un devis : rend le JSON de la sortie structurée, avant tout contrôle (lireReponseDevis puis fabriquerDevis), avec les
 * jetons comptés. Une réponse refusée, coupée ou illisible revient avec brut = null (ses jetons ont coûté quand même).
 */
export async function lireDevisIA(
  { modele = DEVIS_RECU_MODEL, fichier, tranche, groupe, effort = "low", maxTokens = 32000, repli = true }: {
    modele?: string;
    fichier?: FichierDevis;
    tranche?: TexteDeTranche;
    groupe: readonly string[];
    effort?: Effort;
    maxTokens?: number;
    /**
     * Repli côté serveur sur un refus (pas pour Haiku) : un autre modèle peut répondre, et le coût réel se calcule alors sur
     * le modèle qui a répondu (message.model). Éteint quand le coût doit être celui d'un seul modèle (l'essai, la réservation
     * du plafond).
     */
    repli?: boolean;
  },
  { client = new Anthropic({ maxRetries: 2 }), signal }: { client?: Anthropic; signal?: AbortSignal } = {},
): Promise<LectureBrute> {
  const fallback = repli && !modele.startsWith("claude-haiku") ? { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const } : {};
  const debut = Date.now();
  const message = await client.beta.messages
    .stream({ ...requeteDevis({ modele, fichier, tranche, groupe, effort }), max_tokens: maxTokens, ...fallback }, { signal })
    .finalMessage();
  const u = message.usage;
  const usage = { input: u.input_tokens, output: u.output_tokens, cacheEcrit: u.cache_creation_input_tokens ?? 0, cacheLu: u.cache_read_input_tokens ?? 0 };
  let brut: unknown = null;
  if (message.stop_reason !== "refusal" && message.stop_reason !== "max_tokens") {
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
