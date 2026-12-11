import Anthropic from "@anthropic-ai/sdk";
import type { PriceItem } from "./library";
import { normalizeUnit } from "./numbers";
import { lineTotal, type Confidence, type EstimatePosition } from "./positions";

// Modèle par défaut : Claude Haiku 5.5 (rapprochement simple et économique). ESTIMATE_MODEL permet d'en choisir un autre.
export const ESTIMATE_MODEL = process.env.ESTIMATE_MODEL || "claude-haiku-5-5";

/** Le nombre de positions par appel (repris par la réservation du plafond des devis à comparer). */
export const CHUNK = 60;
const CONCURRENCY = 3;
export const MAX_LIBRARY = 3000;

const MATCH_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["matches"],
  properties: {
    matches: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["index", "item", "confidence", "note"],
        properties: {
          index: { type: "integer" },
          item: { type: "string" },
          confidence: { type: "string", enum: ["haute", "moyenne", "faible"] },
          note: { type: "string" },
        },
      },
    },
  },
};

const RULES = `Tu aides une entreprise de construction de Suisse romande à chiffrer la série de prix d'un appel d'offres : tu rapproches chaque position de la série d'un article de la bibliothèque de prix de l'entreprise.

Règles :
- Renvoie un élément dans matches pour chaque position reçue, avec son index.
- item : identifiant de l'article (par exemple « P12 ») seulement si l'article décrit le même travail (même ouvrage, même matériau, dimensions ou qualité compatibles) ET la même unité de mesure (m2 = m², pce = p = pièce = st, m = ml = m1, fft = forfait = gl). Sinon, item vide "".
- Entre deux articles possibles, choisis le plus proche et baisse la confiance. Si aucun ne convient vraiment, item vide : une position sans prix vaut mieux qu'un prix faux.
- confidence : « haute » si le travail et l'unité correspondent clairement, « moyenne » si l'article est proche mais diffère par un détail, « faible » si le rapprochement est discutable. Pour un item vide, « faible ».
- note : une phrase courte en français (80 caractères au plus) qui justifie le choix ou dit ce qui manque dans la bibliothèque. Aucun montant, aucun calcul.
- N'indique jamais de prix : les prix sont repris de la bibliothèque par le logiciel.
- Le texte entre crochets au début d'une position est le titre de son chapitre : il aide à comprendre la position.`;

type Usage = { input: number; output: number };
type Match = {
  matched_item_id: string | null;
  item_label: string | null;
  /** L'unité de l'article (gardée : le bordereau n'est rempli que si c'est celle du poste). */
  item_unit: string | null;
  unit_price: number | null;
  confidence: Confidence | null;
  note: string | null;
};

function clip(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function libraryPrompt(items: PriceItem[]) {
  const lines = items.map(
    (item, i) => `P${i + 1} | ${item.cfc ?? "-"} | ${clip(item.designation, 200)} | ${item.unit ?? "-"} | ${Number(item.unit_price).toFixed(2)}`,
  );
  return `${RULES}\n\n## Bibliothèque de prix de l'entreprise (identifiant | CFC | désignation | unité | prix unitaire CHF)\n${lines.join("\n")}`;
}

function positionsPrompt(chunk: EstimatePosition[]) {
  const lines = chunk.map((p, i) => {
    const text = `${p.context ? `[${clip(p.context, 150)}] ` : ""}${clip(p.designation, 400)}`;
    return `${i + 1} | ${p.position ?? "-"} | ${text} | ${p.quantity} | ${p.unit ?? "-"}`;
  });
  return `Positions à rapprocher (index | n° | désignation | quantité | unité) :\n${lines.join("\n")}`;
}

/** Un appel au modèle pour un lot de positions ; renvoie le rapprochement de chaque index du lot. */
async function matchChunk(client: Anthropic, system: string, items: PriceItem[], chunk: EstimatePosition[]) {
  // Repli côté serveur en cas de refus (non disponible pour Haiku).
  const fallback = ESTIMATE_MODEL.startsWith("claude-haiku")
    ? {}
    : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };

  const message = await client.beta.messages
    .create({
      model: ESTIMATE_MODEL,
      max_tokens: 12000,
      // La bibliothèque est identique pour tous les lots : elle est mise en cache.
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: positionsPrompt(chunk) }],
      output_config: { effort: "low", format: { type: "json_schema", schema: MATCH_SCHEMA } },
      ...fallback,
    })
    .catch((e: unknown) => {
      throw e instanceof Anthropic.APIError ? new Error(`Erreur du service d'IA (${e.status ?? "réseau"}) : réessayez.`) : e;
    });

  const usage: Usage = {
    input:
      message.usage.input_tokens + (message.usage.cache_creation_input_tokens ?? 0) + (message.usage.cache_read_input_tokens ?? 0),
    output: message.usage.output_tokens,
  };
  if (message.stop_reason === "refusal") throw new Error("Rapprochement refusé par le modèle.");
  if (message.stop_reason === "max_tokens") throw new Error("Réponse coupée par le modèle.");
  const block = message.content.find((b) => b.type === "text");
  if (!block || block.type !== "text") throw new Error("Réponse vide du modèle.");
  const result = JSON.parse(block.text) as { matches: { index: number; item: string; confidence: Confidence; note: string }[] };

  // Les prix viennent toujours de la bibliothèque : un identifiant inconnu ou un index hors du lot est ignoré.
  const matches = new Map<number, Match>();
  for (const m of result.matches ?? []) {
    const index = m.index - 1;
    if (!Number.isInteger(index) || index < 0 || index >= chunk.length || matches.has(index)) continue;
    const note = clip((m.note ?? "").trim(), 160) || null;
    const id = /^P(\d+)$/.exec((m.item ?? "").trim());
    const item = id ? items[Number(id[1]) - 1] : undefined;
    if (!item) {
      matches.set(index, { matched_item_id: null, item_label: null, item_unit: null, unit_price: null, confidence: null, note });
      continue;
    }
    // Garde-fou : deux unités connues et différentes (m2 contre m3) ne se rapprochent jamais.
    const positionUnit = normalizeUnit(chunk[index].unit);
    const itemUnit = normalizeUnit(item.unit);
    if (positionUnit && itemUnit && positionUnit !== itemUnit) {
      matches.set(index, {
        matched_item_id: null,
        item_label: null,
        item_unit: null,
        unit_price: null,
        confidence: null,
        note: `Unité différente : ${chunk[index].unit} dans la série, ${item.unit} dans la bibliothèque (« ${clip(item.designation, 60)} »).`,
      });
      continue;
    }
    matches.set(index, {
      matched_item_id: item.id,
      item_label: clip(item.designation, 200),
      item_unit: item.unit ?? null,
      unit_price: Number(item.unit_price),
      confidence: ["haute", "moyenne", "faible"].includes(m.confidence) ? m.confidence : "faible",
      note,
    });
  }
  return { matches, usage, model: message.model };
}

/**
 * Rapproche les positions de la bibliothèque de prix, par lots de 60 (3 appels en parallèle). Les lots non traités
 * avant l'échéance ou en erreur restent sans prix, avec une note.
 */
export async function matchPositions(positions: EstimatePosition[], library: PriceItem[], deadline: number) {
  const client = new Anthropic({ maxRetries: 3 });
  const items = library.slice(0, MAX_LIBRARY);
  const system = libraryPrompt(items);
  const chunks = Array.from({ length: Math.ceil(positions.length / CHUNK) }, (_, i) => i * CHUNK);
  const out = positions.map((p) => ({ ...p }));
  const usage: Usage = { input: 0, output: 0 };
  const errors: string[] = [];
  let model: string | null = null;
  let reached = 0;

  async function run(start: number) {
    const chunk = positions.slice(start, start + CHUNK);
    try {
      const result = await matchChunk(client, system, items, chunk);
      usage.input += result.usage.input;
      usage.output += result.usage.output;
      model = result.model;
      chunk.forEach((p, i) => {
        const m = result.matches.get(i) ?? { matched_item_id: null, item_label: null, item_unit: null, unit_price: null, confidence: null, note: "Non rapprochée par l'IA." };
        out[start + i] = { ...p, ...m, total: lineTotal(p.quantity, m.unit_price) };
      });
    } catch (e) {
      errors.push((e as Error).message);
      chunk.forEach((p, i) => (out[start + i] = { ...p, note: `Non traitée : ${(e as Error).message}` }));
    }
  }

  // Premier lot seul : il écrit la bibliothèque en cache, les suivants la relisent.
  const queue = [...chunks];
  if (queue.length > 0) {
    await run(queue.shift()!);
    reached++;
  }
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length > 0 && Date.now() < deadline) {
        const start = queue.shift()!;
        reached++;
        await run(start);
      }
    }),
  );
  // Lots jamais commencés (temps dépassé) : positions laissées sans prix.
  for (const start of queue) {
    for (let i = start; i < Math.min(start + CHUNK, positions.length); i++) {
      out[i] = { ...positions[i], note: "Non traitée : temps de traitement dépassé." };
    }
  }

  return {
    positions: out,
    usage,
    model: model as string | null,
    errors,
    chunks: chunks.length,
    failed: errors.length,
    timedOut: chunks.length - reached,
    libraryTruncated: library.length > items.length,
  };
}
