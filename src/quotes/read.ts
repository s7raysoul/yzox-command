import Anthropic, { toFile } from "@anthropic-ai/sdk";
import type { PriceItem } from "@/estimates/library";
import { normalizeUnit, round2 } from "@/estimates/numbers";
import type { Confidence } from "@/estimates/positions";
import { MAX_QUOTE_POSITIONS, quoteLineTotal, type QuestionDuPoste, type QuotePosition } from "./positions";

// Modèle par défaut : Claude Opus 5.5 (lecture de dessins techniques : cotes, échelle, surfaces). QUOTE_MODEL permet d'en choisir un autre.
export const QUOTE_MODEL = process.env.QUOTE_MODEL || "claude-opus-5-5";

const MAX_LIBRARY = 3000;
export const QUOTE_UNITS = ["m2", "m3", "m", "pce", "h", "fft", "kg", "t", "l", "j"] as const;

export type PlanFile = { name: string; mediaType: "application/pdf" | "image/jpeg" | "image/png" | "image/webp"; data: Uint8Array };
export type QuoteCompany = { name: string; cfc_codes: string[]; activity_description: string | null };

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["positions", "remarks", "questions"],
  properties: {
    positions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["cfc", "designation", "quantity", "unit", "item", "source", "confidence", "note"],
        properties: {
          cfc: { type: "string" },
          designation: { type: "string" },
          quantity: { type: "number" },
          unit: { type: "string", enum: [...QUOTE_UNITS] },
          item: { type: "string" },
          source: { type: "string" },
          confidence: { type: "string", enum: ["haute", "moyenne", "faible"] },
          note: { type: "string" },
        },
      },
    },
    remarks: { type: "string" },
    // Questions au patron, une par poste au plus (troisième vague) : poste = numéro du poste dans positions (1 pour le
    // premier) ; chaque choix donne une quantité (0 : inchangée) ou un article (« P19 » ; "" : inchangé).
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["poste", "question", "choix"],
        properties: {
          poste: { type: "integer" },
          question: { type: "string" },
          choix: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["libelle", "quantite", "item"],
              properties: { libelle: { type: "string" }, quantite: { type: "number" }, item: { type: "string" } },
            },
          },
        },
      },
    },
  },
};

const RULES = `Tu es métreur pour une entreprise de construction de Suisse romande. À partir des plans d'architecte et de la description des travaux écrite par l'entreprise, tu établis les postes de son devis : pour chaque prestation, la quantité mesurée sur les plans et l'article correspondant de sa bibliothèque de prix.

Ce qu'il faut chiffrer :
- Uniquement les travaux de la description de l'entreprise, et seulement ceux de son métier (ses codes CFC). Les notes et cartouches des plans ne sont que du contexte. Si rien ne relève de son métier, renvoie une liste vide et explique-le dans remarks.
- Les plans distinguent souvent l'existant, ce qui est à démolir et ce qui est à construire : mesure seulement ce que visent les travaux décrits. Les surfaces extérieures (pergola, couvert, terrasse) et ce qui est à démolir ne comptent que si la description les demande.
- Si plusieurs plans montrent le même niveau ou la même vue (même titre, mêmes pièces), n'en utilise qu'un : le plus récent d'après le cartouche (indice, date, « Modif »), sinon le plus complet. Ne les additionne jamais et signale ton choix dans remarks.

Comment mesurer :
- Utilise d'abord ce qui est écrit sur les plans : surfaces des pièces, cotes en cm, ouvertures « largeur/hauteur » en cm (« 80/200 » = 80 cm de large, 200 cm de haut), notes, tableaux. Sinon, calcule avec les cotes écrites.
- Une surface écrite dans une pièce est une surface de sol. Pour des murs, calcule périmètre (avec les cotes) × hauteur (lue sur une coupe), moins les ouvertures, et note l'hypothèse. Une toiture cotée en plan est en projection : convertis-la en surface réelle avec la pente lue sur la coupe.
- Ne mesure jamais une longueur à la règle sur le dessin. Si une quantité ne peut pas être établie avec des cotes ou des surfaces écrites, donne ta meilleure estimation avec confidence « faible » et pose une question sur ce poste (voir « Questions à l'entreprise »).

Comment écrire les postes (150 au plus) :
- Une ligne par article de la bibliothèque : additionne les pièces ou les zones et détaille-les dans source. Si un article comprend déjà une prestation (« y compris … »), ne l'ajoute pas en ligne séparée. Pas de ligne de total ni de sous-total.
- item : identifiant de l'article (par exemple « P12 ») seulement s'il décrit la même prestation ; sinon "". Une ligne sans article vaut mieux qu'un article faux : l'entreprise la chiffrera. La quantité est exprimée dans l'unité de l'article choisi (m2 = m², pce = pièce, m = ml, fft = forfait). N'utilise un article à l'heure (h), au jour (j) ou au forfait que si la description le demande.
- designation : la prestation, en français, comme sur un devis.
- cfc : code CFC de la prestation (celui de l'article s'il y en a un).
- source : plan et calcul en une ligne, 200 caractères au plus (ex. « Étage : 17.75 + 22.75 + 26.25 m2 = 66.75 m2 »).
- confidence : « haute » si la quantité est écrite ou se calcule directement avec des cotes, « moyenne » si elle demande une hypothèse simple, « faible » si elle est estimée.
- note : ce qui manque dans la bibliothèque, 120 caractères au plus ; vide sinon, et vide quand une question porte sur ce poste. Aucun montant.
- remarks : hypothèses retenues et points à vérifier avant d'envoyer le devis, 1500 caractères au plus.

Questions à l'entreprise (10 au plus, une par poste au plus) :
- Quand la quantité ou l'article d'un poste est incertain (confiance « faible », deux lectures possibles des plans, deux articles possibles), pose dans questions une question simple, en français courant, comme à un artisan sur le chantier (« Les plinthes font-elles tout le tour de la pièce ? »). Jamais d'identifiant d'article (« P19 »), de mot de confiance ni de code dans la question ni dans les choix.
- poste : numéro du poste concerné dans positions (1 pour le premier).
- choix : 2 à 4 réponses possibles. libelle : la réponse en quelques mots (« Oui, tout le tour »). quantite : la quantité qui en découle, dans l'unité du poste (0 si la réponse ne change pas la quantité). item : l'article de la bibliothèque qui en découle (par exemple « P19 »), "" s'il ne change pas.
- Pas de question quand la quantité est écrite sur les plans ou se calcule directement avec des cotes.
- Ne recopie ni noms ni adresses de personnes. Tu ne fixes jamais de prix : ils sont repris de la bibliothèque par le logiciel.`;

type RawPosition = {
  cfc: string;
  designation: string;
  quantity: number;
  unit: string;
  item: string;
  source: string;
  confidence: Confidence;
  note: string;
};

function clip(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function libraryPrompt(items: PriceItem[]) {
  const lines = items.map((item, i) => `P${i + 1} | ${item.cfc ?? "-"} | ${clip(item.designation, 200)} | ${item.unit ?? "-"}`);
  return `## Bibliothèque de prix de l'entreprise (identifiant | CFC | désignation | unité)\n${lines.join("\n")}`;
}

/**
 * Le code CFC relève-t-il du métier de l'entreprise ? « 214.1 » relève de « 214 » (mais pas « 2141 »), « 251 » de
 * « 25 », « 281.61 » de « 281.6 ».
 */
function inTrade(cfc: string, codes: string[]) {
  return codes.some((code) => {
    if (!cfc.startsWith(code)) return false;
    const next = cfc.charAt(code.length);
    return next === "" || next === "." || code.length < 3 || code.includes(".");
  });
}

/**
 * Postes proposés par le modèle → postes du devis. Le prix est toujours celui de la bibliothèque ; une ligne sans
 * article hors du métier de l'entreprise est écartée (et signalée), un article repris deux fois est signalé.
 */
function toPositions(raw: RawPosition[], items: PriceItem[], codes: string[]) {
  const positions: QuotePosition[] = [];
  const outside: string[] = [];
  const seen = new Map<string, number>();
  // Rang de chaque poste proposé (0 pour le premier) → rang du poste gardé ; absent : poste écarté.
  const rangs = new Map<number, number>();
  for (const [rangPropose, p] of raw.entries()) {
    const designation = clip(String(p.designation ?? ""), 500);
    const quantity = round2(Number(p.quantity));
    if (!designation || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000_000) continue;
    const unit = clip(String(p.unit ?? ""), 20) || null;
    const id = /^P(\d+)$/.exec(String(p.item ?? "").trim());
    const item = id ? items[Number(id[1]) - 1] : undefined;
    let note = nettoyerTexteIA(String(p.note ?? ""), 300) || null;
    let match: PriceItem | undefined = item;
    // Garde-fou : deux unités connues et différentes (m2 contre m) ne prennent jamais le prix de l'article.
    if (item && normalizeUnit(unit) && normalizeUnit(item.unit) && normalizeUnit(unit) !== normalizeUnit(item.unit)) {
      note = `Unité du plan (${unit}) différente de celle de votre prix (${item.unit}) : saisissez le prix.`;
      match = undefined;
    }
    const cfc = clip(match?.cfc ?? String(p.cfc ?? ""), 30) || null;
    if (!match && cfc && codes.length > 0 && !inTrade(cfc, codes)) {
      outside.push(designation);
      continue;
    }
    if (match) {
      const first = seen.get(match.id);
      if (first !== undefined) note = clip(`Même article que le poste ${first + 1} : vérifiez qu'il n'est pas compté deux fois. ${note ?? ""}`, 300);
      else seen.set(match.id, positions.length);
    }
    const unitPrice = match ? Number(match.unit_price) : null;
    rangs.set(rangPropose, positions.length);
    positions.push({
      cfc,
      designation,
      quantity,
      unit,
      matched_item_id: match?.id ?? null,
      item_label: match ? clip(match.designation, 200) : null,
      unit_price: unitPrice,
      total: quoteLineTotal(quantity, unitPrice),
      confidence: ["haute", "moyenne", "faible"].includes(p.confidence) ? p.confidence : "faible",
      source: nettoyerTexteIA(String(p.source ?? ""), 400) || null,
      note,
    });
    if (positions.length >= MAX_QUOTE_POSITIONS) break;
  }
  return { positions, outside, rangs };
}

type RawQuestion = { poste: number; question: string; choix: { libelle: string; quantite: number; item: string }[] };

/**
 * Questions de l'IA → la question de chaque poste concerné (QuestionDuPoste), forme vérifiée à la réception : un poste gardé,
 * une seule question par poste, 10 au plus, 2 à 4 choix utilisables (une quantité positive, ou un article de la
 * bibliothèque à l'unité du poste). Une forme absente ou illisible ne donne aucune question (le devis reste lisible avec
 * ses remarques, comme avant). Module pur, exporté pour les tests (réponses enregistrées).
 */
export function lireQuestions(value: unknown, positions: QuotePosition[], rangs: Map<number, number>, items: PriceItem[]): QuotePosition[] {
  if (!Array.isArray(value)) return positions;
  const avecQuestion = [...positions];
  let nombre = 0;
  for (const q of value as RawQuestion[]) {
    if (nombre >= 10 || !q || typeof q !== "object") continue;
    const rang = typeof q.poste === "number" && Number.isInteger(q.poste) ? rangs.get(q.poste - 1) : undefined;
    const texte = nettoyerTexteIA(String(q.question ?? ""), 200);
    if (rang === undefined || !texte || avecQuestion[rang].question || !Array.isArray(q.choix)) continue;
    const poste = avecQuestion[rang];
    const choix: QuestionDuPoste["choix"] = [];
    for (const c of q.choix.slice(0, 4)) {
      const libelle = c && typeof c === "object" ? nettoyerTexteIA(String(c.libelle ?? ""), 80) : "";
      if (!libelle) continue;
      const quantite = Number(c.quantite);
      const id = /^P(\d+)$/.exec(String(c.item ?? "").trim());
      const item = id ? items[Number(id[1]) - 1] : undefined;
      // Un article d'une autre unité que le poste ne vaut pas pour lui (comme à la lecture des postes).
      const article =
        item && !(normalizeUnit(item.unit) && normalizeUnit(poste.unit) && normalizeUnit(item.unit) !== normalizeUnit(poste.unit))
          ? { id: item.id, designation: clip(item.designation, 200), unit: item.unit, unit_price: Number(item.unit_price) }
          : undefined;
      const qte = Number.isFinite(quantite) && quantite > 0 && quantite <= 1_000_000_000 ? round2(quantite) : undefined;
      if (qte === undefined && !article) continue;
      choix.push({ libelle, ...(qte !== undefined ? { quantite: qte } : {}), ...(article ? { article } : {}) });
    }
    if (choix.length < 2) continue;
    avecQuestion[rang] = { ...poste, question: { texte, choix } };
    nombre++;
  }
  return avecQuestion;
}

/**
 * Texte de l'IA sans ses restes techniques (« ```Wait``` », accents graves, espaces en trop), coupé à `max` caractères.
 * Appliqué à la réception (note, source, remarques, questions) ; l'affichage nettoie aussi les devis lus avant.
 */
export function nettoyerTexteIA(text: string, max: number) {
  return clip(text.replace(/```[\s\S]*?```/g, " ").replace(/`+/g, ""), max);
}

/** Message utile pour une erreur du service d'IA : réessayer ne sert à rien si les plans sont refusés ou le crédit épuisé. */
function apiError(e: InstanceType<typeof Anthropic.APIError>) {
  const text = e.message ?? "";
  if (/credit balance/i.test(text)) return new Error("Service d'IA indisponible (crédit épuisé) : prévenez l'administrateur.");
  if (/prompt is too long|too many (pages|images)/i.test(text)) {
    return new Error("Trop de pages de plans pour une seule lecture : déposez seulement les plans utiles aux travaux.");
  }
  if (e.status === 413 || (e.status === 400 && /pdf|document|image|page|file/i.test(text))) {
    return new Error("Plans refusés par le service d'IA (fichier trop lourd, protégé ou illisible) : exportez-les en PDF depuis le logiciel de l'architecte, ou déposez-en moins.");
  }
  if (e.status === 400) return new Error("Erreur du service d'IA (400) : réessayez ou prévenez l'administrateur.");
  return new Error(`Erreur du service d'IA (${e.status ?? "réseau"}) : réessayez.`);
}

/**
 * Lit les plans et la description des travaux, et propose les postes du devis avec leurs quantités et l'article de la
 * bibliothèque qui correspond. Les plans arrivent un par un (un seul en mémoire à la fois) et passent par la Files API
 * (pas de limite de taille de requête) ; ils sont supprimés du service d'IA à la fin, même en cas d'échec, et y
 * expirent de toute façon au bout d'une heure.
 */
export async function readPlans({
  plans,
  library,
  company,
  description,
  deadline,
}: {
  plans: AsyncIterable<PlanFile>;
  library: PriceItem[];
  company: QuoteCompany;
  description: string;
  /** Heure limite (ms) : la lecture est interrompue avant l'arrêt de la tâche de fond. */
  deadline: number;
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(0, deadline - Date.now()));
  const signal = controller.signal;
  const client = new Anthropic({ maxRetries: 2 });
  const items = library.slice(0, MAX_LIBRARY);
  const uploaded: { id: string; name: string; pdf: boolean }[] = [];

  try {
    for await (const plan of plans) {
      const meta = await client.files.upload(
        { file: await toFile(plan.data, plan.name, { type: plan.mediaType }), expires_in_seconds: 3600 },
        { signal, timeout: Math.max(1000, deadline - Date.now()) },
      );
      uploaded.push({ id: meta.id, name: plan.name, pdf: plan.mediaType === "application/pdf" });
    }

    // Repli côté serveur en cas de refus (non disponible pour Haiku).
    const fallback = QUOTE_MODEL.startsWith("claude-haiku")
      ? {}
      : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };

    // Chaque plan est précédé de son nom : une image n'a pas de titre, et l'IA cite le plan dans source.
    const planBlocks: Anthropic.Beta.BetaContentBlockParam[] = uploaded.flatMap(({ id, name, pdf }) => [
      { type: "text" as const, text: `Plan : ${name}${pdf ? "" : " (image)"}` },
      pdf
        ? { type: "document" as const, title: name, source: { type: "file" as const, file_id: id } }
        : { type: "image" as const, source: { type: "file" as const, file_id: id } },
    ]);
    const companyText = [
      `Entreprise : ${company.name}`,
      `Codes CFC : ${company.cfc_codes.join(", ") || "non renseignés"}`,
      company.activity_description ? `Activités : ${clip(company.activity_description, 600)}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    // Streaming : la lecture de plusieurs plans prend quelques minutes.
    const message = await client.beta.messages
      .stream(
        {
          model: QUOTE_MODEL,
          max_tokens: 64000,
          system: [
            { type: "text", text: RULES },
            // Bibliothèque identique d'un devis à l'autre de l'entreprise : mise en cache.
            { type: "text", text: libraryPrompt(items), cache_control: { type: "ephemeral" } },
          ],
          messages: [
            {
              role: "user",
              content: [
                ...planBlocks,
                { type: "text", text: `${companyText}\n\nTravaux à chiffrer, décrits par l'entreprise :\n${description}\n\nÉtablis les postes du devis.` },
              ],
            },
          ],
          output_config: { effort: "high", format: { type: "json_schema", schema: SCHEMA } },
          ...fallback,
        },
        { signal, timeout: Math.max(1000, deadline - Date.now()) },
      )
      .finalMessage();

    const usage = {
      input: message.usage.input_tokens + (message.usage.cache_creation_input_tokens ?? 0) + (message.usage.cache_read_input_tokens ?? 0),
      output: message.usage.output_tokens,
    };
    if (message.stop_reason === "refusal") throw new Error("Lecture des plans refusée par le modèle.");
    if (message.stop_reason === "max_tokens") throw new Error("Réponse trop longue : répartissez les travaux sur plusieurs devis.");
    // Avec le repli côté serveur, la réponse valable suit le dernier bloc « fallback » (avant : la sortie abandonnée).
    const lastFallback = message.content.map((b) => b.type as string).lastIndexOf("fallback");
    const block = message.content.slice(lastFallback + 1).find((b) => b.type === "text");
    if (!block || block.type !== "text") throw new Error("Réponse vide du modèle.");
    let result: { positions: RawPosition[]; remarks: string; questions?: unknown };
    try {
      result = JSON.parse(block.text);
    } catch {
      throw new Error("Réponse illisible du service d'IA : réessayez.");
    }

    const { positions: lues, outside, rangs } = toPositions(result.positions ?? [], items, company.cfc_codes);
    // Questions par poste : vérifiées ici ; sans elles (forme absente ou illisible), les remarques d'aujourd'hui suffisent.
    const positions = lireQuestions((result as { questions?: unknown }).questions, lues, rangs, items);
    const remarks = [
      nettoyerTexteIA(String(result.remarks ?? ""), 3000),
      outside.length > 0 ? `Hors du métier de l'entreprise, non repris : ${clip(outside.join(" ; "), 600)}.` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    return {
      positions,
      remarks: remarks || null,
      model: message.model,
      usage,
      plans: uploaded.length,
      libraryTruncated: library.length > items.length,
    };
  } catch (e) {
    if (signal.aborted) throw new Error("Lecture trop longue : déposez seulement les plans utiles aux travaux, puis réessayez.");
    throw e instanceof Anthropic.APIError ? apiError(e) : e;
  } finally {
    clearTimeout(timer);
    await Promise.allSettled(uploaded.map(({ id }) => client.files.delete(id)));
  }
}
