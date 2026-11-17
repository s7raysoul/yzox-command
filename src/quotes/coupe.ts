import { materialFor, type Material } from "@/brand/material";
import { round2 } from "@/estimates/numbers";
import { formatChf } from "@/offers/outcomes";
import { cfcGroup } from "./cfc-group";
import type { QuotePosition } from "./positions";

// La coupe d'un devis : ses couches dessinées comme une coupe de toiture, l'épaisseur de chacune proportionnelle à son HT.
// Module pur (géométrie et phrase lue). Son dessin (components/ui/coupe.tsx) est parti au ménage (lot 8) : plus rien ne le dessine.

export type CoupeLayer = {
  key: string;
  /** « Couverture en tuiles plates à emboîtement… », « CFC 224 Couverture », « Autres (3 postes) ». */
  label: string;
  /** HT ; null pour « À chiffrer ». */
  amount: number | null;
  /** Hachure : materialFor([code CFC]), sinon celle de l'entreprise. */
  material: Material;
  /** Option non choisie et poste sans prix : en tireté. */
  state: "compte" | "option" | "a_chiffrer";
  /** Sens de la hachure : deux voisines de même matière en sens opposé. */
  hatch: "droite" | "gauche";
};

type CoupePosition = Pick<QuotePosition, "cfc" | "designation" | "total" | "unit_price" | "option">;
type Draft = Omit<CoupeLayer, "hatch">;

/** Matière d'un code CFC (« 224.0 » : bois), sinon celle de l'entreprise. */
function materialOf(cfc: string | null | undefined, fallback: Material): Material {
  const code = cfc?.trim();
  if (!code) return fallback;
  const material = materialFor([code]);
  return material === "generique" ? fallback : material;
}

function oneLine(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

/** Les couches en tireté d'un même genre : une par poste jusqu'à cap, sinon une seule qui les réunit. */
function dashedLayers(
  items: { index: number; position: CoupePosition }[],
  cap: number,
  one: (item: { index: number; position: CoupePosition }) => Draft,
  all: (items: { index: number; position: CoupePosition }[]) => Draft,
): Draft[] {
  if (items.length === 0) return [];
  return items.length <= cap ? items.map(one) : [all(items)];
}

/**
 * Couches d'un devis : une par groupe CFC s'il y en a au moins deux parmi les postes comptés, sinon une par poste ; dans
 * l'ordre du devis (premier poste ou groupe en haut, comme la couverture au-dessus du lattage), au plus maxLayers couches
 * comptées (les plus lourdes, le reste dans « Autres »), puis en tireté les options non choisies et les postes sans prix.
 */
export function coupeLayers(input: {
  positions: CoupePosition[];
  chosen?: ReadonlySet<number>;
  fallbackMaterial: Material;
  maxLayers?: number;
}): CoupeLayer[] {
  const { positions, chosen = new Set<number>(), fallbackMaterial, maxLayers = 6 } = input;
  const counted: { index: number; position: CoupePosition }[] = [];
  const options: { index: number; position: CoupePosition }[] = [];
  const unpriced: { index: number; position: CoupePosition }[] = [];
  positions.forEach((position, index) => {
    if (position.option && !chosen.has(index)) options.push({ index, position });
    else if (position.unit_price === null || position.total === null) unpriced.push({ index, position });
    else counted.push({ index, position });
  });

  const groupOf = (position: CoupePosition) => {
    const code = position.cfc?.trim();
    return code ? cfcGroup(code) : null;
  };
  const byGroup = new Set(counted.map(({ position }) => groupOf(position)?.code ?? "")).size >= 2;

  let layers: Draft[];
  if (byGroup) {
    const groups = new Map<string, Draft>();
    for (const { position } of counted) {
      const group = groupOf(position);
      const key = group?.code ?? "";
      let layer = groups.get(key);
      if (!layer) {
        layer = {
          key: `cfc:${key || "autres"}`,
          label: group ? `CFC ${group.code}${group.label ? ` ${group.label}` : ""}` : "Autres travaux",
          amount: 0,
          material: group ? materialOf(group.code, fallbackMaterial) : fallbackMaterial,
          state: "compte",
        };
        groups.set(key, layer);
      }
      layer.amount = round2((layer.amount ?? 0) + (position.total ?? 0));
    }
    layers = [...groups.values()];
  } else {
    layers = counted.map(({ index, position }) => ({
      key: `poste:${index}`,
      label: oneLine(position.designation),
      amount: position.total,
      material: materialOf(position.cfc, fallbackMaterial),
      state: "compte",
    }));
  }

  // Trop de couches : les plus lourdes gardent leur rang, les autres se réunissent en bas, de matière générique.
  const max = Math.max(2, maxLayers);
  if (layers.length > max) {
    const kept = new Set(
      layers
        .map((layer, index) => ({ amount: layer.amount ?? 0, index }))
        .sort((a, b) => b.amount - a.amount || a.index - b.index)
        .slice(0, max - 1)
        .map(({ index }) => index),
    );
    const rest = layers.filter((_, index) => !kept.has(index));
    layers = [
      ...layers.filter((_, index) => kept.has(index)),
      {
        key: "autres",
        label: `Autres (${rest.length} ${byGroup ? "groupes" : "postes"})`,
        amount: round2(rest.reduce((sum, layer) => sum + (layer.amount ?? 0), 0)),
        material: "generique",
        state: "compte",
      },
    ];
  }

  // Tireté : deux lignes par genre sur une planche, une seule sur une vignette (elle doit tenir dans 120 px).
  const cap = maxLayers >= 6 ? 2 : 1;
  const dashed = [
    ...dashedLayers(
      options,
      cap,
      ({ index, position }) => ({
        key: `option:${index}`,
        label: `Option : ${oneLine(position.designation)}`,
        amount: position.total,
        material: materialOf(position.cfc, fallbackMaterial),
        state: "option",
      }),
      (items) => ({
        key: "options",
        label: `Options non choisies (${items.length})`,
        amount: round2(items.reduce((sum, { position }) => sum + (position.total ?? 0), 0)),
        material: fallbackMaterial,
        state: "option",
      }),
    ),
    ...dashedLayers(
      unpriced,
      cap,
      ({ index, position }) => ({
        key: `a-chiffrer:${index}`,
        label: `À chiffrer : ${oneLine(position.designation)}`,
        amount: null,
        material: materialOf(position.cfc, fallbackMaterial),
        state: "a_chiffrer",
      }),
      (items) => ({ key: "a-chiffrer", label: `À chiffrer (${items.length} postes)`, amount: null, material: fallbackMaterial, state: "a_chiffrer" }),
    ),
  ];

  let previous: CoupeLayer | null = null;
  const result: CoupeLayer[] = [];
  for (const layer of layers) {
    const hatch: CoupeLayer["hatch"] = previous && previous.material === layer.material && previous.hatch === "droite" ? "gauche" : "droite";
    previous = { ...layer, hatch };
    result.push(previous);
  }
  return [...result, ...dashed.map((layer): CoupeLayer => ({ ...layer, hatch: "droite" }))];
}

/** Une coupe se dessine seulement à partir de 2 couches comptées : avec une seule, elle ne porterait que le total, déjà écrit à côté. */
export function hasCoupe(layers: CoupeLayer[]): boolean {
  return layers.filter((layer) => layer.state === "compte").length >= 2;
}

/** Cote d'une couche sur la planche : montant sur sa ligne (centre `y`), libellé dessous ; `lines` lignes de 18 px lui sont
 *  réservées (1 : montant et libellé coupé sur la même ligne ; 2 ou 3 : libellé sur 1 ou 2 lignes sous le montant). */
export type CoupeNote = { y: number; lines: 1 | 2 | 3; leader: boolean };

export type CoupeGeometry = {
  height: number;
  /** labelY : centre du texte de la cote, à 18 px au moins du précédent (de haut en bas) ; leader : trait de rappel si labelY ≠ centre de la couche.
   *  note : la même cote avec son libellé, pour la planche. */
  layers: (CoupeLayer & { y: number; h: number; labelY: number; leader: boolean; note: CoupeNote })[];
  /** Somme des couches comptées, ou `total` passé (HT accepté). */
  total: number;
  /** Lue par les lecteurs d'écran. */
  sentence: string;
};

/** Épaisseurs des couches comptées : proportionnelles au HT, minLayer au moins, en pixels entiers dont la somme vaut avail. */
function thicknesses(weights: number[], avail: number, minLayer: number) {
  const count = weights.length;
  if (count === 0) return [];
  if (avail <= count * minLayer) return weights.map(() => minLayer);
  const fixed = new Set<number>();
  let sizes = weights.map(() => minLayer);
  for (;;) {
    const free = weights.map((_, index) => index).filter((index) => !fixed.has(index));
    const rest = avail - fixed.size * minLayer;
    const sum = free.reduce((total, index) => total + weights[index], 0);
    sizes = weights.map((weight, index) => (fixed.has(index) ? minLayer : sum > 0 ? (rest * weight) / sum : rest / free.length));
    const under = free.filter((index) => sizes[index] < minLayer);
    if (under.length === 0) break;
    for (const index of under) fixed.add(index);
  }
  // Arrondi au pixel sans perdre la hauteur : les plus grands restes reçoivent le pixel qui manque.
  const floors = sizes.map((size) => Math.max(minLayer, Math.floor(size)));
  let missing = avail - floors.reduce((total, size) => total + size, 0);
  const order = sizes.map((size, index) => ({ index, rest: size - Math.floor(size) })).sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (missing <= 0) break;
    floors[index] += 1;
    missing -= 1;
  }
  return floors;
}

/**
 * Libellé lu d'une couche : celui d'un poste s'arrête à la première parenthèse, virgule ou point-virgule (80 caractères au
 * plus) ; ceux des groupes et des réunions (« CFC 224 Couverture », « À chiffrer (3 postes) ») restent entiers.
 */
function spokenLabel(layer: CoupeLayer) {
  if (!/^(poste|option|a-chiffrer):/.test(layer.key)) return layer.label;
  const short = layer.label.split(/\s\(|,|;|\s–\s/)[0].trim();
  return short.length > 80 ? `${short.slice(0, 79).replace(/\s+\S*$/, "")}…` : short;
}

/**
 * Centres des premières lignes des textes de cote : chacun au plus près du milieu de sa couche, de haut en bas, à `block` au
 * moins du précédent (hauteur réservée à un texte), puis remontés si le dernier sort du bas.
 */
function placeTexts(bands: { y: number; h: number }[], height: number, labelGap: number, block: number) {
  const half = labelGap / 2;
  const count = bands.length;
  const centers = bands.map((band) => band.y + band.h / 2);
  centers.forEach((center, index) => {
    centers[index] = Math.max(center, index === 0 ? half : centers[index - 1] + block);
  });
  if (count > 0 && count * block <= height && centers[count - 1] > height - block + half) {
    centers[count - 1] = height - block + half;
    for (let index = count - 2; index >= 0; index -= 1) centers[index] = Math.min(centers[index], centers[index + 1] - block);
  }
  return centers;
}

/** Un texte décalé du milieu de sa couche reçoit un trait de rappel. */
function isOff(center: number, band: { y: number; h: number }) {
  return Math.abs(center - (band.y + band.h / 2)) > 0.5;
}

/**
 * Géométrie de la coupe pour une hauteur donnée : couches de haut en bas, `gap` px entre deux couches, les couches comptées
 * proportionnelles au HT (minLayer au moins), les couches en tireté à minLayer chacune, en bas. Si minLayer ne tient pas,
 * la hauteur grandit (jamais d'épaisseur sous le minimum). Les textes des cotes sont posés de haut en bas, à labelGap au moins
 * l'un de l'autre et dans la hauteur ; un texte décalé de sa couche reçoit un trait de rappel. Sur la planche (`note`), chaque
 * texte se voit réserver 1 à 3 lignes de labelGap, sans jamais empiéter sur le suivant.
 */
export function coupeGeometry(
  layers: CoupeLayer[],
  options: { height: number; minLayer?: number; gap?: number; labelGap?: number; total?: number; title: string },
): CoupeGeometry {
  const { minLayer = 14, gap = 2, labelGap = 18, title } = options;
  const count = layers.length;
  const height = Math.max(options.height, count * minLayer + Math.max(0, count - 1) * gap);
  const countedIndexes = layers.flatMap((layer, index) => (layer.state === "compte" ? [index] : []));
  const dashedCount = count - countedIndexes.length;
  const avail = height - Math.max(0, count - 1) * gap - dashedCount * minLayer;
  const sizes = thicknesses(
    countedIndexes.map((index) => Math.max(0, layers[index].amount ?? 0)),
    avail,
    minLayer,
  );

  let y = 0;
  const bands = layers.map((_, index) => {
    const position = countedIndexes.indexOf(index);
    const h = position >= 0 ? sizes[position] : minLayer;
    const top = y;
    y += h + gap;
    return { y: top, h };
  });

  // Montants seuls (vignette) : une ligne chacun. Planche : deux lignes au moins (le libellé sous le montant, sur toute la
  // largeur) quand elles tiennent toutes dans la hauteur, puis une troisième là où l'écart jusqu'au texte suivant la laisse.
  const amounts = placeTexts(bands, height, labelGap, labelGap);
  const block = count * 2 * labelGap <= height ? 2 * labelGap : labelGap;
  const notes = placeTexts(bands, height, labelGap, block);
  const placed = layers.map((layer, index) => {
    const room = (index < count - 1 ? notes[index + 1] : height + labelGap / 2) - notes[index];
    const lines = Math.min(3, Math.max(1, Math.floor(room / labelGap + 1e-9))) as CoupeNote["lines"];
    return {
      ...layer,
      ...bands[index],
      labelY: amounts[index],
      leader: isOff(amounts[index], bands[index]),
      note: { y: notes[index], lines, leader: isOff(notes[index], bands[index]) },
    };
  });

  const counted = layers.filter((layer) => layer.state === "compte");
  const total = options.total ?? round2(counted.reduce((sum, layer) => sum + (layer.amount ?? 0), 0));
  const parts = layers.map((layer) => (layer.amount === null ? spokenLabel(layer) : `${spokenLabel(layer)}, ${formatChf(layer.amount)}`));
  const name = title.charAt(0).toLowerCase() + title.slice(1);
  const sentence =
    `Coupe du ${name} : ${counted.length} couche${counted.length > 1 ? "s" : ""}, ${formatChf(total)} HT.` +
    (parts.length > 0 ? ` ${parts.join(" ; ")}.` : "");

  return { height, layers: placed, total, sentence };
}
