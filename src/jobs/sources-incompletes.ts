import { SOURCES } from "@/lib/referentiels";

// Les sources d'un lot de collecte qui n'ont pas fini (module pur) : ce que l'alerte du lot en dit, et les noms des sources en
// mots simples (« Vaud », « simap.ch »). Lu par l'alerte (src/push/send.ts) et par le rattrapage du matin.

const champs = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Le nom d'une source pour le patron : « Vaud », « simap.ch ». */
export function nomDeSource(code: string): string {
  return SOURCES.find((s) => s.code === code)?.label ?? code;
}

/** Les sources d'une tâche « collect » (payload.sources). */
export function sourcesDe(payload: unknown): string[] {
  const s = champs(payload).sources;
  return Array.isArray(s) ? s.filter((x): x is string => typeof x === "string") : [];
}

/** « Vaud », « Vaud et de Genève », « Vaud, de Genève et de Fribourg » (à lire après « de »). */
export function enumerer(noms: readonly string[]) {
  if (noms.length <= 1) return noms[0] ?? "";
  return `${noms.slice(0, -1).join(", de ")} et de ${noms[noms.length - 1]}`;
}

export type CollecteDuLot = { payload: unknown; status: string; result: unknown };

/**
 * Les sources d'un lot qui n'ont pas fini, dans l'ordre des sources : une collecte en échec (la source n'a pas répondu, ou la
 * tâche a été coupée et marquée par le rattrapage), ou finie avec une source en échec, des compléments (avis PDF) coupés par
 * l'heure, ou des avis pas tous triés. Pour une collecte finie, les sources de son résultat en défaut ; le tri arrêté en route
 * (l'heure, la base ou l'IA qui ne répondaient pas, des avis encore tenus par une autre collecte), toutes ses sources.
 *
 * Une source dont seules des communes manquent (partielle « communes » : service des communes lent, ou l'heure passée pendant
 * leur recherche) n'est pas nommée : tous ses avis sont lus, enregistrés et comptés, rien n'est à faire, et la commune est
 * retrouvée à la prochaine collecte. Le panneau Sources des Réglages et l'accueil le disent (« Collecte partielle »).
 */
export function sourcesIncompletesDe(collectes: readonly CollecteDuLot[]): string[] {
  const codes = new Set<string>();
  for (const c of collectes) {
    const sources = sourcesDe(c.payload);
    if (c.status === "error") {
      for (const s of sources) codes.add(s);
      continue;
    }
    if (c.status !== "done") continue;
    const r = champs(c.result);
    const summaries = Array.isArray(r.summaries) ? r.summaries.map(champs) : [];
    const enDefaut = summaries
      .filter((s) => s.status === "error" || (s.partielle && champs(s.partielle).raison !== "communes"))
      .map((s) => String(s.source));
    for (const s of enDefaut) codes.add(s);
    // Le tri arrêté en route (à l'heure, la base ou l'IA qui ne répondaient pas, des avis encore tenus par une autre collecte) :
    // toutes les sources de la collecte (une seule, le matin).
    const arrete = champs(r.analysis).arrete;
    if (typeof arrete === "string" && ["temps", "base", "ia", "autre"].includes(arrete) && enDefaut.length === 0) for (const s of sources) codes.add(s);
  }
  const ordre = SOURCES.map((s) => s.code as string);
  return [...codes].sort((a, b) => (ordre.indexOf(a) + 1 || 99) - (ordre.indexOf(b) + 1 || 99));
}

/** La phrase de l'alerte : « La collecte de Vaud n'a pas fini : la suite viendra à la prochaine collecte. » ; null si rien. */
export function phraseSourcesIncompletes(codes: readonly string[]): string | null {
  if (codes.length === 0) return null;
  const noms = enumerer(codes.map(nomDeSource));
  return codes.length === 1
    ? `La collecte de ${noms} n'a pas fini : la suite viendra à la prochaine collecte.`
    : `Les collectes de ${noms} n'ont pas fini : la suite viendra à la prochaine collecte.`;
}
