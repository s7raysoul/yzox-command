import { projectHeading } from "./format";

// Titres « criés » par la source (souvent simap) remis en casse de phrase pour l'affichage : la donnée ne change pas.

// Sigles connus : gardés en capitales.
const ACRONYMS = new Set(["CFC", "SIA", "PAC", "PPE", "EMS", "HES", "CID", "ESE", "SA", "AG", "SIG", "CHUV", "EPFL"]);
// Unités électriques : réécrites ainsi, quelle que soit leur casse dans la source (« 24 KV » devient « 24 kV »).
const UNITS = new Map(["kV", "kW", "kWh", "MW", "MWh"].map((unit) => [unit.toLowerCase(), unit]));

const LETTER_RE = /\p{L}/u;
const WORD_RE = /[\p{L}\p{N}]+/gu;

/** Lettre en capitale (elle a une minuscule distincte). */
function isUpper(char: string) {
  return char !== char.toLowerCase() && char === char.toUpperCase();
}

/** Plus de 60 % de capitales parmi au moins 8 lettres : un titre « crié » par la source. */
export function isShouting(text: string): boolean {
  let letters = 0;
  let upper = 0;
  for (const char of text) {
    if (!LETTER_RE.test(char)) continue;
    letters += 1;
    if (isUpper(char)) upper += 1;
  }
  return letters >= 8 && upper / letters > 0.6;
}

/** Caractère sans accent ni casse, pour retrouver une commune écrite « GENEVE » ou « Genève ». */
function fold(char: string) {
  return char.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function isWordChar(char: string | undefined) {
  return char !== undefined && /[\p{L}\p{N}]/u.test(char);
}

/** Passages de text qui sont un mot de keep (sans casse ni accents, mots entiers), avec la graphie de keep. */
function keptRanges(text: string, keep: readonly string[]) {
  const chars = [...text];
  // Texte replié caractère par caractère, avec pour chaque caractère replié le rang du caractère d'origine.
  const folded: string[] = [];
  const origin: number[] = [];
  chars.forEach((char, index) => {
    for (const part of fold(char)) {
      folded.push(part);
      origin.push(index);
    }
  });
  const haystack = folded.join("");
  const ranges: { start: number; end: number; text: string }[] = [];
  for (const word of keep) {
    const needle = [...word.trim()].map(fold).join("");
    if (!needle) continue;
    let from = 0;
    for (;;) {
      const at = haystack.indexOf(needle, from);
      if (at < 0) break;
      from = at + 1;
      const start = origin[at];
      const end = origin[at + needle.length - 1] + 1;
      if (isWordChar(chars[start - 1]) || isWordChar(chars[end])) continue;
      if (ranges.some((r) => start < r.end && end > r.start)) continue;
      ranges.push({ start, end, text: word.trim() });
    }
  }
  return { chars, ranges: ranges.sort((a, b) => a.start - b.start) };
}

/** Un mot du titre crié : sigle connu, unité, mot avec un chiffre (« B12 », « SF6 ») gardés ; le reste en minuscules. */
function caseWord(word: string) {
  if (/\p{N}/u.test(word)) return word;
  const unit = UNITS.get(word.toLowerCase());
  if (unit) return unit;
  if (ACRONYMS.has(word.toUpperCase()) && word === word.toUpperCase()) return word;
  return word.toLowerCase();
}

/**
 * Titre en casse de phrase pour l'affichage (la donnée ne change pas) : tout en minuscules sauf la première lettre, les mots
 * de keep (communes, retrouvées sans casse ni accents, réécrites comme dans keep), les sigles connus (CFC, SIA, PAC, PPE,
 * EMS, HES, CID, ESE, SA, AG, SIG, CHUV, EPFL), les unités (kV, kW, kWh, MW, MWh, réécrites ainsi quelle que soit leur casse)
 * et les mots qui contiennent un chiffre (« B12 », « SF6 »). Texte rendu tel quel s'il ne crie pas.
 */
export function sentenceCase(text: string, options: { keep?: readonly string[] } = {}): string {
  if (!isShouting(text)) return text;
  const { chars, ranges } = keptRanges(text, (options.keep ?? []).filter(Boolean));
  let out = "";
  let index = 0;
  for (const range of ranges) {
    out += chars.slice(index, range.start).join("").replace(WORD_RE, caseWord) + range.text;
    index = range.end;
  }
  out += chars.slice(index).join("").replace(WORD_RE, caseWord);
  // Première lettre en capitale (après d'éventuels guillemets ou chiffres : « 3 villas » reste ainsi).
  const first = out.search(/\p{L}/u);
  if (first < 0 || /\p{N}/u.test(out.slice(0, first))) return out;
  return out.slice(0, first) + out.charAt(first).toUpperCase() + out.slice(first + 1);
}

type HeadingProject = {
  title: string | null;
  description: string | null;
  nature: string | null;
  commune: string | null;
  project_analyses?: { summary: string | null } | { summary: string | null }[] | null;
};

/** Coupe un texte à max caractères, « … » compris, de préférence entre deux mots. */
function clip(text: string, max: number) {
  if (text.length <= max) return text;
  const cut = text.slice(0, Math.max(1, max - 1));
  const space = cut.lastIndexOf(" ");
  const base = space >= max * 0.6 ? cut.slice(0, space) : cut;
  return `${base.replace(/[\s,;:.–-]+$/u, "")}…`;
}

/**
 * Le titre d'un projet tel qu'il s'affiche partout : sentenceCase(projectHeading(p), { keep: [commune] }), une ligne, coupé à
 * `max` caractères avec « … » si demandé. Seule entrée pour les titres de projet à l'écran : Projets, Agenda, Tri, palette,
 * fiche du lieu et son titre d'onglet, chose à faire « Préparez l'offre », lettres d'À valider, lignes du Suivi.
 */
export function displayHeading(p: HeadingProject, options: { max?: number; fallback?: string } = {}): string {
  const heading = projectHeading(p, options.fallback).replace(/\s+/g, " ").trim();
  const commune = p.commune?.trim();
  const text = sentenceCase(heading, { keep: commune ? [commune] : [] });
  return options.max ? clip(text, options.max) : text;
}
