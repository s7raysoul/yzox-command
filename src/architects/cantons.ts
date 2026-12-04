// Les 26 cantons suisses (sigle et nom), dans l'ordre officiel : la même liste que public.cantons_suisses() de la base
// (migration 20261204100000). Gardée ici plutôt que lue dans la base : aucune lecture de plus à l'ouverture d'un écran.
// cantons.test.ts la compare au texte de la migration : une liste qui change d'un côté et pas de l'autre fait échouer les essais.

export const CANTONS = [
  { sigle: "ZH", nom: "Zurich" },
  { sigle: "BE", nom: "Berne" },
  { sigle: "LU", nom: "Lucerne" },
  { sigle: "UR", nom: "Uri" },
  { sigle: "SZ", nom: "Schwytz" },
  { sigle: "OW", nom: "Obwald" },
  { sigle: "NW", nom: "Nidwald" },
  { sigle: "GL", nom: "Glaris" },
  { sigle: "ZG", nom: "Zoug" },
  { sigle: "FR", nom: "Fribourg" },
  { sigle: "SO", nom: "Soleure" },
  { sigle: "BS", nom: "Bâle-Ville" },
  { sigle: "BL", nom: "Bâle-Campagne" },
  { sigle: "SH", nom: "Schaffhouse" },
  { sigle: "AR", nom: "Appenzell Rhodes-Extérieures" },
  { sigle: "AI", nom: "Appenzell Rhodes-Intérieures" },
  { sigle: "SG", nom: "Saint-Gall" },
  { sigle: "GR", nom: "Grisons" },
  { sigle: "AG", nom: "Argovie" },
  { sigle: "TG", nom: "Thurgovie" },
  { sigle: "TI", nom: "Tessin" },
  { sigle: "VD", nom: "Vaud" },
  { sigle: "VS", nom: "Valais" },
  { sigle: "NE", nom: "Neuchâtel" },
  { sigle: "GE", nom: "Genève" },
  { sigle: "JU", nom: "Jura" },
] as const;

export type SigleCanton = (typeof CANTONS)[number]["sigle"];

/** Les quatre cantons de l'application, montrés d'abord partout (pastilles, choix du canton). */
export const CANTONS_DE_L_APPLICATION: readonly SigleCanton[] = ["VD", "FR", "GE", "NE"];

const PAR_SIGLE = new Map<string, string>(CANTONS.map((c) => [c.sigle, c.nom]));

export function estUnCanton(valeur: unknown): valeur is SigleCanton {
  return typeof valeur === "string" && PAR_SIGLE.has(valeur);
}

/** « FR » → « Fribourg » ; un sigle inconnu tel quel. */
export function nomDuCanton(sigle: string): string {
  return PAR_SIGLE.get(sigle) ?? sigle;
}

/** Les cantons pour un choix : ceux de l'application d'abord, puis les autres dans l'ordre alphabétique de leur nom. */
export function cantonsPourChoisir(): { sigle: SigleCanton; nom: string; application: boolean }[] {
  const appli = CANTONS_DE_L_APPLICATION.map((s) => ({ sigle: s, nom: nomDuCanton(s), application: true }));
  const autres = CANTONS.filter((c) => !CANTONS_DE_L_APPLICATION.includes(c.sigle))
    .map((c) => ({ sigle: c.sigle, nom: c.nom as string, application: false }))
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  return [...appli, ...autres];
}

/**
 * La mention de la source des cantons déduits de l'adresse, demandée par la licence du répertoire officiel des localités
 * (swisstopo) : une fois, en bas du carnet des architectes ; en court sur la fiche, à côté d'un canton déduit.
 */
export const SOURCE_DES_CANTONS = "Cantons d'après le répertoire officiel des localités : Office fédéral de topographie swisstopo.";
export const SOURCE_COURTE = "répertoire officiel des localités, swisstopo";
