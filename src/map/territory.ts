import { addDays } from "@/documents/status";

// La Carte, « le territoire » (module pur) : sous le zoom 10 une marque par canton, aux zooms 10 et 11 une marque par commune
// (dédoublonnées à l'écran), puis les points teintés par urgence. Le jaune n'est qu'un point (ferme d'ici 7 jours), le fond
// jaune est réservé à « ferme aujourd'hui ».

export type MapPoint = {
  id: string;
  heading: string;
  commune: string | null;
  canton: string;
  kind: string;
  lat: number;
  lon: number;
  score: number | null;
  windowEnd: string | null;
};

/** Ce que la page transmet au composant client : un tuple, comme MapProject aujourd'hui (« pour alléger la page », vérifié :
 *  carte/types.ts) ; 1'233 à 3'000 points en objets à 9 clés pèseraient 60 à 70 % de plus. */
export type MapPointTuple = [
  id: string,
  heading: string,
  commune: string | null,
  canton: string,
  kind: string,
  lat: number,
  lon: number,
  score: number | null,
  windowEnd: string | null,
];

export function toTuple(p: MapPoint): MapPointTuple {
  return [p.id, p.heading, p.commune, p.canton, p.kind, p.lat, p.lon, p.score, p.windowEnd];
}

export function fromTuple(t: MapPointTuple): MapPoint {
  const [id, heading, commune, canton, kind, lat, lon, score, windowEnd] = t;
  return { id, heading, commune, canton, kind, lat, lon, score, windowEnd };
}

/** closingSoon : un pertinent ferme d'ici 7 jours (point jaune) ; closingToday : un pertinent ferme aujourd'hui (fond jaune). */
export type AreaMark = { key: string; label: string; lat: number; lon: number; relevant: number; closingSoon: boolean; closingToday: boolean };

/** Pertinent : au moins une entreprise à 2 ou plus. */
function isRelevant(p: MapPoint) {
  return p.score != null && p.score >= 2;
}

function closesWithin(p: MapPoint, today: string, days: number) {
  return p.windowEnd != null && p.windowEnd >= today && p.windowEnd <= addDays(today, days);
}

/** Clé d'une commune, comme commune_key en SQL : sans casse, accents, apostrophes ni traits d'union, sans « (VD) » final. */
export function communeKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s*\([^)]*\)\s*$/, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Commune et canton à l'écran : « Carouge, GE ». La graphie publiée porte souvent déjà le canton (« Carouge (GE) ») : ce seul
 * suffixe est retiré pour ne pas l'écrire deux fois ; une autre parenthèse reste (« Forel (Lavaux), VD »).
 */
export function communePlace(label: string, canton: string): string {
  const name = label.trim();
  const suffix = `(${canton.trim()})`.toUpperCase();
  const bare = name.toUpperCase().endsWith(suffix) ? name.slice(0, -suffix.length).trim() : name;
  return `${bare || name}, ${canton}`;
}

/** Graphie la plus fréquente (« Veyrier » plutôt que « veyrier »), puis la première dans l'ordre alphabétique. */
function mostFrequent(names: string[]) {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))[0]?.[0] ?? "";
}

function marksBy(points: MapPoint[], today: string, keyOf: (p: MapPoint) => string | null, labelOf: (group: MapPoint[]) => string): AreaMark[] {
  const groups = new Map<string, MapPoint[]>();
  for (const p of points) {
    if (!isRelevant(p)) continue;
    const key = keyOf(p);
    if (!key) continue;
    const group = groups.get(key) ?? [];
    group.push(p);
    groups.set(key, group);
  }
  return [...groups.entries()].map(([key, group]) => ({
    key,
    label: labelOf(group),
    lat: group.reduce((sum, p) => sum + p.lat, 0) / group.length,
    lon: group.reduce((sum, p) => sum + p.lon, 0) / group.length,
    relevant: group.length,
    closingSoon: group.some((p) => closesWithin(p, today, 7)),
    closingToday: group.some((p) => p.windowEnd === today),
  }));
}

/** Une marque par commune qui a au moins un chantier pertinent : position moyenne, nombre de pertinents. Clé « VD:crissier ». */
export function communeMarks(points: MapPoint[], today: string): AreaMark[] {
  return marksBy(
    points,
    today,
    (p) => {
      const key = p.commune ? communeKey(p.commune) : "";
      return key ? `${p.canton}:${key}` : null;
    },
    (group) => mostFrequent(group.map((p) => p.commune!.trim())),
  );
}

/** Une marque par canton (sous le zoom 10) : « VD 243 » (label « VD », relevant 243), position moyenne des pertinents du canton. */
export function cantonMarks(points: MapPoint[], today: string): AreaMark[] {
  return marksBy(
    points,
    today,
    (p) => `canton:${p.canton}`,
    (group) => group[0].canton,
  );
}

/** Dédoublonnage glouton : marques triées par pertinents décroissants, une marque n'est gardée que si aucune marque déjà
 *  gardée n'est à moins de `minPx` (32) à l'écran ; `project` convertit lat/lon en pixels au zoom courant. */
export function spreadMarks(marks: AreaMark[], project: (lat: number, lon: number) => { x: number; y: number }, minPx = 32): AreaMark[] {
  const kept: { mark: AreaMark; x: number; y: number }[] = [];
  const ordered = [...marks].sort((a, b) => b.relevant - a.relevant || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const mark of ordered) {
    const { x, y } = project(mark.lat, mark.lon);
    if (kept.every((k) => Math.hypot(k.x - x, k.y - y) >= minPx)) kept.push({ mark, x, y });
  }
  return kept.map((k) => k.mark);
}

/** Teinte d'un point : « signal » (pertinent qui ferme d'ici 7 jours), « ink » (pertinent), « faint » (possible ou non classé). */
export function pointTone(p: MapPoint, today: string): "signal" | "ink" | "faint" {
  if (!isRelevant(p)) return "faint";
  return closesWithin(p, today, 7) ? "signal" : "ink";
}

/** Les communes les plus actives (8 au plus), du plus grand nombre de pertinents au plus petit. */
export function topCommunes(marks: AreaMark[], limit = 8): AreaMark[] {
  return [...marks].sort((a, b) => b.relevant - a.relevant || a.label.localeCompare(b.label, "fr")).slice(0, limit);
}
