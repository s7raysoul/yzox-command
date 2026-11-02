import { round2 } from "@/estimates/numbers";
import { addDays } from "@/documents/status";
import { CLOSED_OUTCOMES, OUTCOMES } from "./outcomes";

// Suivi commercial en liste (module pur) : les affaires groupées par étape, dans l'ordre où l'argent attend ; « Gagné » et
// « Perdu » à part, repliés.

/** Ordre où l'argent attend ; « Gagné » et « Perdu » à part, repliés. */
export const PIPELINE_ORDER = ["devis", "visite", "reponse", "en_attente"] as const;

export type PipelineItem = { key: string; outcome: string; amount: number | null; nextActionOn: string | null; kind: "devis" | "envoi" };

const LABELS = new Map<string, string>(OUTCOMES.map((o) => [o.code, o.label]));

function sum(items: PipelineItem[]) {
  return round2(items.reduce((total, item) => total + (item.amount ?? 0), 0));
}

/**
 * Les quatre étapes de PIPELINE_ORDER, dans cet ordre et vides comprises (l'appelant n'affiche que les étapes non vides et
 * passe les codes des vides à emptyStagesSentence), puis les affaires gagnées et perdues. Une affaire sans étape notée
 * attend : « En attente ».
 */
export function groupPipeline<T extends PipelineItem>(items: T[]): { groups: { code: string; label: string; items: T[]; total: number }[]; won: T[]; lost: T[] } {
  const stage = (item: T) => (item.outcome && LABELS.has(item.outcome) ? item.outcome : "en_attente");
  const groups = PIPELINE_ORDER.map((code) => {
    const own = items.filter((item) => stage(item) === code);
    return { code, label: LABELS.get(code) ?? code, items: own, total: sum(own) };
  });
  return { groups, won: items.filter((item) => item.outcome === "gagne"), lost: items.filter((item) => item.outcome === "perdu") };
}

/** « 1 devis », « 2 envois », « 3 affaires » (devis et envois mêlés). */
function countLabel(items: PipelineItem[]) {
  const n = items.length;
  const kinds = new Set(items.map((item) => item.kind));
  if (kinds.size === 1 && kinds.has("devis")) return `${n} devis`;
  if (kinds.size === 1 && kinds.has("envoi")) return `${n} ${n > 1 ? "envois" : "envoi"}`;
  return `${n} ${n > 1 ? "affaires" : "affaire"}`;
}

/** « Devis envoyé : CHF 17'915.50 HT, 1 devis » (total exact, formatChf sans arrondi : il ne contredit pas la ligne dessous) ;
 *  nom : « devis », « envoi(s) », ou « affaire(s) » si mêlés. L'arrondi au franc reste aux cases de cartouche. */
export function groupHeading(code: string, items: PipelineItem[]): { label: string; amount: number; count: string } {
  return { label: LABELS.get(code) ?? code, amount: sum(items), count: countLabel(items) };
}

const EMPTY_WORDS: Record<string, string> = {
  devis: "avec devis envoyé",
  visite: "en visite",
  reponse: "avec réponse reçue",
  en_attente: "en attente",
};

/** « Aucune affaire en visite, avec réponse reçue ou en attente. » ; null si aucun groupe vide. */
export function emptyStagesSentence(codes: string[]): string | null {
  const words = PIPELINE_ORDER.filter((code) => codes.includes(code)).map((code) => EMPTY_WORDS[code]);
  if (words.length === 0) return null;
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} ou ${words[words.length - 1]}`;
  return `Aucune affaire ${list}.`;
}

/** Puces de la prochaine action : « Dans 3 jours », « Dans 1 semaine », « Dans 2 semaines » (dates AAAA-MM-JJ). */
export function nextActionChips(today: string): { date: string; label: string }[] {
  return [
    { date: addDays(today, 3), label: "Dans 3 jours" },
    { date: addDays(today, 7), label: "Dans 1 semaine" },
    { date: addDays(today, 14), label: "Dans 2 semaines" },
  ];
}

/** Affaire ouverte (ni gagnée ni perdue) sans prochaine action. */
export function lacksNextAction(item: PipelineItem): boolean {
  return !CLOSED_OUTCOMES.includes(item.outcome) && !item.nextActionOn;
}
