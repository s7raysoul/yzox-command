export const CANTONS = [
  { code: "VD", label: "Vaud" },
  { code: "FR", label: "Fribourg" },
  { code: "GE", label: "Genève" },
  { code: "NE", label: "Neuchâtel" },
] as const;

export type CantonCode = (typeof CANTONS)[number]["code"];

export const CANTON_CODES: readonly string[] = CANTONS.map((c) => c.code);

export const PROJECT_SIZES = [
  { code: "petit", label: "Petits travaux" },
  { code: "moyen", label: "Chantiers moyens" },
  { code: "grand", label: "Gros chantiers" },
] as const;

export const PROJECT_SIZE_CODES: readonly string[] = PROJECT_SIZES.map((s) => s.code);

// Codes des frais de construction (CFC, norme CRB) les plus utiles pour le ciblage.
export const CFC_GROUPS = [
  {
    label: "Travaux préparatoires",
    codes: [
      { code: "112", label: "Démolition" },
      { code: "201", label: "Fouilles et terrassement" },
    ],
  },
  {
    label: "Gros œuvre",
    codes: [
      { code: "211", label: "Maçonnerie et béton armé" },
      { code: "214", label: "Charpente" },
    ],
  },
  {
    label: "Enveloppe du bâtiment",
    codes: [
      { code: "221", label: "Fenêtres et portes extérieures" },
      { code: "222", label: "Ferblanterie" },
      { code: "224", label: "Couverture" },
      { code: "225", label: "Étanchéité" },
      { code: "225.4", label: "Revêtements coupe-feu" },
      { code: "226", label: "Isolation et crépissage de façade" },
      { code: "227", label: "Peinture extérieure" },
      { code: "228", label: "Stores et protections solaires" },
    ],
  },
  {
    label: "Installations techniques",
    codes: [
      { code: "23", label: "Électricité" },
      { code: "24", label: "Chauffage et ventilation" },
      { code: "25", label: "Sanitaire" },
      { code: "258", label: "Agencement de cuisine" },
      { code: "26", label: "Ascenseurs" },
    ],
  },
  {
    label: "Aménagements intérieurs",
    codes: [
      { code: "271", label: "Plâtrerie" },
      { code: "272", label: "Serrurerie" },
      { code: "273", label: "Menuiserie intérieure" },
      { code: "281", label: "Chapes et revêtements de sol" },
      { code: "281.4", label: "Revêtements de sol en pierre naturelle" },
      { code: "281.6", label: "Carrelage (sols)" },
      { code: "282.2", label: "Revêtements de paroi en pierre naturelle" },
      { code: "282.4", label: "Faïence et carrelage mural" },
      { code: "283", label: "Faux-plafonds" },
      { code: "283.1", label: "Faux-plafonds en métal" },
      { code: "283.2", label: "Faux-plafonds en plâtre" },
      { code: "283.3", label: "Faux-plafonds en fibres minérales" },
      { code: "283.4", label: "Faux-plafonds en bois" },
      { code: "283.5", label: "Faux-plafonds en matières synthétiques ou textiles" },
      { code: "285", label: "Peinture intérieure" },
      { code: "287", label: "Nettoyage" },
    ],
  },
  {
    label: "Extérieurs",
    codes: [{ code: "421", label: "Aménagements extérieurs et jardins" }],
  },
] as const;

// Sous-codes de matériau des faux-plafonds, ceux du CFC officiel (CRB, BKP 2017 : 283.1 métal, 283.2 plâtre, 283.3 fibres
// minérales, 283.4 bois et dérivés du bois, 283.5 matières synthétiques, textiles ; 283.0 « échafaudages » n'est pas un
// matériau). Ils servent au tri et aux fiches (décision du patron du 15.11.2026 : le bois va à la Charpente, le reste à la
// Plâtrerie), pas au rangement d'un devis : un poste 283.x reste sous « Faux-plafonds » (cfcGroup).
export const CFC_MATERIAUX_FAUX_PLAFONDS: readonly string[] = ["283.1", "283.2", "283.3", "283.4", "283.5"];

// Pierre naturelle (CFC officiel, CRB, BKP 2017 : 281.4 Bodenbeläge aus Naturstein, 282.2 Wandbekleidungen aus Naturstein ;
// libellés français de simap). FS Carrelage la pose (réponse du patron du 15.11.2026). Comme les matériaux des
// faux-plafonds, ces codes servent au tri et aux fiches, pas au rangement d'un devis : un poste 281.4 reste sous
// « 281 Chapes et revêtements de sol », un poste 282.2 sous « CFC 282 », comme avant leur entrée dans la liste.
export const CFC_PIERRE_NATURELLE: readonly string[] = ["281.4", "282.2"];

/** Codes de la liste qui ne font pas de groupe dans un devis (cfcGroup) : le poste reste sous le groupe d'avant. */
export const CFC_SANS_GROUPE_DEVIS: readonly string[] = [...CFC_MATERIAUX_FAUX_PLAFONDS, ...CFC_PIERRE_NATURELLE];

export const CFC_LABELS: Record<string, string> = Object.fromEntries(
  CFC_GROUPS.flatMap((g) => g.codes.map((c) => [c.code, c.label])),
);

// authorized : feu vert juridique obtenu. ready : collecteur codé. short : nom affiché à côté d'un projet.
export const SOURCES = [
  { code: "simap", label: "simap.ch", short: "simap.ch", detail: "Appels d'offres publics", authorized: true, ready: true },
  { code: "vd_camac", label: "Vaud", short: "CAMAC", detail: "CAMAC", authorized: true, ready: true },
  { code: "ge_sitg", label: "Genève", short: "SITG", detail: "SITG (données ouvertes)", authorized: true, ready: true },
  { code: "ne_sitn", label: "Neuchâtel", short: "SITN", detail: "SITN", authorized: true, ready: true },
  { code: "fr_fo", label: "Fribourg", short: "Feuille officielle", detail: "Feuille officielle", authorized: true, ready: true },
] as const;

/** Nom d'une source affiché partout, le canton d'abord : « Vaud (CAMAC) », « simap.ch ». */
export const SOURCE_LABELS: Record<string, string> = Object.fromEntries(
  SOURCES.map((s) => [s.code, s.short === s.label ? s.label : `${s.label} (${s.short})`]),
);
