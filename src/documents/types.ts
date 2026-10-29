// Types de documents du dossier administratif, avec les mots qui les désignent dans les listes de pièces des appels d'offres.
export type DocType = "avs" | "suva" | "impots" | "lpp" | "cct" | "rc" | "registre_commerce" | "poursuites" | "autre";

export const DOC_TYPES: { code: DocType; label: string; short: string; keywords: RegExp | null }[] = [
  { code: "avs", label: "AVS – attestation de paiement des cotisations", short: "AVS", keywords: /\bavs\b|caisse de compensation/i },
  { code: "suva", label: "SUVA – assurance accidents (LAA)", short: "SUVA", keywords: /\bsuva\b|\blaa\b|assurance[- ]accidents?/i },
  { code: "impots", label: "Impôts – attestation fiscale", short: "Impôts", keywords: /imp[ôo]ts?\b|fiscal/i },
  { code: "lpp", label: "LPP – prévoyance professionnelle", short: "LPP", keywords: /\blpp\b|pr[ée]voyance|2e pilier/i },
  { code: "cct", label: "CCT / commission paritaire", short: "CCT", keywords: /\bcct\b|convention collective|paritaire/i },
  // « RC » en majuscules seulement : « extrait RC » désigne aussi le registre du commerce (testé avant).
  {
    code: "rc",
    label: "Assurance RC",
    short: "Assurance RC",
    keywords: /[Rr]esponsabilit[ée] [Cc]ivile|RESPONSABILIT[EÉ] CIVILE|\bRC\b/,
  },
  {
    code: "registre_commerce",
    label: "Extrait du registre du commerce",
    short: "Registre du commerce",
    keywords: /registre du commerce|extrait (du |d'un )?RC\b/i,
  },
  { code: "poursuites", label: "Extrait de l'office des poursuites", short: "Poursuites", keywords: /poursuites/i },
  { code: "autre", label: "Autre", short: "Autre", keywords: null },
];

export const DOC_TYPE_CODES = DOC_TYPES.map((d) => d.code);

const BY_CODE = new Map(DOC_TYPES.map((d) => [d.code, d]));

export function isDocType(value: string): value is DocType {
  return BY_CODE.has(value as DocType);
}

export function docTypeLabel(code: string) {
  return BY_CODE.get(code as DocType)?.label ?? code;
}

export function docTypeShort(code: string) {
  return BY_CODE.get(code as DocType)?.short ?? code;
}

// Ordre de recherche : le registre du commerce avant l'assurance RC (« extrait RC »).
const MATCH_ORDER: DocType[] = ["registre_commerce", "poursuites", "avs", "suva", "impots", "lpp", "cct", "rc"];

/**
 * Types de documents cités dans une pièce demandée (« Attestations AVS, LPP et SUVA » → avs, suva, lpp).
 * Correspondance par mots-clés : une indication, pas une garantie.
 */
export function matchDocTypes(text: string): DocType[] {
  const found: DocType[] = [];
  for (const code of MATCH_ORDER) {
    const keywords = BY_CODE.get(code)?.keywords;
    if (!keywords || !keywords.test(text)) continue;
    // « Extrait RC » compte pour le registre du commerce, pas pour l'assurance.
    if (code === "rc" && found.includes("registre_commerce") && !/responsabilit[ée] civile|assurance/i.test(text)) continue;
    found.push(code);
  }
  return found;
}

/** Premier type de document cité dans le texte, ou null. */
export function matchDocType(text: string): DocType | null {
  return matchDocTypes(text)[0] ?? null;
}
