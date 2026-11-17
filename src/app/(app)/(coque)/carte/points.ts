import { addDays } from "@/documents/status";
import { communeKey, type AreaMark } from "@/map/territory";
import { ETAPES, HORS_RAIL, type Etape, type HorsRail } from "@/chantiers/rail";

// La Carte (lot 7a, map_points de la migration 20261117300000) : chaque chantier placé, avec sa note de 0 à 5, son étape (ou
// ce qui l'a sorti des listes) et sa fin (délai d'offre ou fin d'enquête), comme partout ailleurs dans l'application. Module
// pur : les points, leur teinte, les marques des cantons et des communes. Chaque nombre compte des points de la même lecture.

export type PointCarte = {
  id: string;
  lat: number;
  lon: number;
  commune: string | null;
  canton: string;
  kind: string;
  /** 0 à 5, la meilleure des entreprises choisies ; null : pas encore lu. */
  note: number | null;
  etape: Etape | null;
  horsRail: HorsRail | null;
  /** Jour du délai d'offre ou de la fin d'enquête (AAAA-MM-JJ). */
  fin: string | null;
};

/** Ce que la page transmet au composant client : un tuple (plusieurs milliers de points restent légers). */
export type TuplePoint = [
  id: string,
  lat: number,
  lon: number,
  commune: string | null,
  canton: string,
  kind: string,
  note: number | null,
  etape: Etape | null,
  horsRail: HorsRail | null,
  fin: string | null,
];

export function versTuple(p: PointCarte): TuplePoint {
  return [p.id, p.lat, p.lon, p.commune, p.canton, p.kind, p.note, p.etape, p.horsRail, p.fin];
}

export function depuisTuple(t: TuplePoint): PointCarte {
  const [id, lat, lon, commune, canton, kind, note, etape, horsRail, fin] = t;
  return { id, lat, lon, commune, canton, kind, note, etape, horsRail, fin };
}

const ETAPES_CONNUES = new Set<string>(ETAPES.map((e) => e.code));

/** Une ligne de map_points : une étape ou une sortie inconnue n'est pas devinée (nulle). */
export function lirePoint(row: {
  id: string;
  lat: number;
  lon: number;
  commune: string | null;
  canton: string;
  kind: string;
  note: number | null;
  etape: string | null;
  hors_rail: string | null;
  fin: string | null;
}): PointCarte {
  const round = (v: number) => Math.round(v * 1e5) / 1e5;
  return {
    id: row.id,
    lat: round(row.lat),
    lon: round(row.lon),
    commune: row.commune?.trim() || null,
    canton: row.canton,
    kind: row.kind,
    note: typeof row.note === "number" && row.note >= 0 && row.note <= 5 ? row.note : null,
    etape: row.etape && ETAPES_CONNUES.has(row.etape) ? (row.etape as Etape) : null,
    horsRail: row.hors_rail && Object.hasOwn(HORS_RAIL, row.hors_rail) ? (row.hors_rail as HorsRail) : null,
    fin: row.fin ?? null,
  };
}

function fermeDIci(p: Pick<PointCarte, "fin">, aujourdhui: string, jours: number) {
  return p.fin != null && p.fin >= aujourdhui && p.fin <= addDays(aujourdhui, jours);
}

/**
 * Teinte d'un point : « presse » (orangé : ferme d'ici 7 jours), « fort » (noté 4 ou 5), « faible » (noté 3 ou moins, ou pas
 * encore noté), « sorti » (écarté, perdu, délai passé… : hors des étapes). Ce qui est sorti ne presse plus.
 */
export function tonPoint(p: PointCarte, aujourdhui: string): "presse" | "fort" | "faible" | "sorti" {
  if (p.horsRail) return "sorti";
  if (fermeDIci(p, aujourdhui, 7)) return "presse";
  return p.note != null && p.note >= 4 ? "fort" : "faible";
}

/** L'état d'un chantier en mots : son étape (« Gardé »), sinon ce qui l'a sorti des listes (« Écarté ») ; null sans ligne. */
export function etatPoint(p: Pick<PointCarte, "etape" | "horsRail">): string | null {
  if (p.etape) return ETAPES.find((e) => e.code === p.etape)?.libelle ?? null;
  if (p.horsRail) return HORS_RAIL[p.horsRail];
  return null;
}

/** La note en mots : « Noté 4/5 », « Pas encore noté ». */
export function notePoint(note: number | null): string {
  return note == null ? "Pas encore noté" : `Noté ${note}/5`;
}

/**
 * Le filtre de note de la carte (p_note_min, 20261117310000) : il ne cache que les chantiers à l'étape Nouveau ou sans étape
 * notés en dessous ; un chantier gardé, contacté, en devis ou signé reste, même mal noté. Le libellé le dit.
 */
export const NOTES_CARTE = [
  { code: "4", texte: "Cacher les nouveaux notés moins de 4" },
  { code: "5", texte: "Cacher les nouveaux notés moins de 5" },
] as const;

/** Les entreprises envoyées à map_points : [id] pour une entreprise, null pour toutes (un tableau vide rendrait zéro point). */
export function entreprisesCarte(id: string | null | undefined): string[] | null {
  return id ? [id] : null;
}

/**
 * Avec « Toutes », un chantier prend la meilleure note parmi les entreprises : presque tous les points sont foncés. La légende
 * le dit, et dit comment voir la note d'une entreprise. null avec une entreprise choisie.
 */
export function noteAvecToutes(toutes: boolean): string | null {
  return toutes ? "Avec toutes les entreprises, la note est la meilleure des cinq : choisissez une entreprise pour voir la sienne." : null;
}

/** Graphie la plus fréquente d'un groupe (« Veyrier » plutôt que « veyrier »), puis la première dans l'ordre alphabétique. */
function plusFrequente(noms: string[]) {
  const n = new Map<string, number>();
  for (const nom of noms) n.set(nom, (n.get(nom) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))[0]?.[0] ?? "";
}

function marques(points: readonly PointCarte[], aujourdhui: string, cle: (p: PointCarte) => string | null, nom: (g: PointCarte[]) => string): AreaMark[] {
  const groupes = new Map<string, PointCarte[]>();
  for (const p of points) {
    const k = cle(p);
    if (!k) continue;
    groupes.set(k, [...(groupes.get(k) ?? []), p]);
  }
  return [...groupes.entries()].map(([key, g]) => ({
    key,
    label: nom(g),
    lat: g.reduce((s, p) => s + p.lat, 0) / g.length,
    lon: g.reduce((s, p) => s + p.lon, 0) / g.length,
    // Tous les chantiers placés du groupe (la carte montre ceux de la sélection, pas seulement les mieux notés).
    relevant: g.length,
    closingSoon: g.some((p) => !p.horsRail && fermeDIci(p, aujourdhui, 7)),
    closingToday: g.some((p) => !p.horsRail && p.fin === aujourdhui),
  }));
}

/** Une marque par commune (clé « VD:crissier » : « Carouge » et « Carouge (GE) » se rejoignent). */
export function marquesCommunes(points: readonly PointCarte[], aujourdhui: string): AreaMark[] {
  return marques(
    points,
    aujourdhui,
    (p) => (p.commune && communeKey(p.commune) ? `${p.canton}:${communeKey(p.commune)}` : null),
    (g) => plusFrequente(g.map((p) => p.commune!)),
  );
}

/** Une marque par canton (« VD 243 »). */
export function marquesCantons(points: readonly PointCarte[], aujourdhui: string): AreaMark[] {
  return marques(points, aujourdhui, (p) => `canton:${p.canton}`, (g) => g[0].canton);
}
