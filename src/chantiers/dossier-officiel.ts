import { jourMois } from "./aujourdhui";

// « Ouvrir le dossier officiel » (module pur) : la page publique la plus précise du dossier chez l'autorité, que le patron
// ouvre lui-même dans un nouvel onglet (il passe la vérification anti-robot s'il y en a une, télécharge les plans, puis les
// dépose dans le devis). L'application ne lit jamais ces sites : c'est un lien, rien de plus (docs/sources.md, recherches
// du 4.12.2026). Chaque adresse est construite à partir d'un hôte fixe et d'un numéro vérifié ; aucun lien enregistré n'est
// recopié tel quel.
//
// - Fribourg : la liste des mises à l'enquête du SeCA (fr.ch), recherche par n° FRIAC déjà remplie (?dossier_number=, la page
//   lance la recherche à l'ouverture ; vérifié le 4.12.2026). Le dossier complet, plans compris, s'ouvre d'un appui, après une
//   vérification anti-robot que la personne passe elle-même.
// - Neuchâtel : le géoportail du SITN, sur l'enquête (?wfs_layer=…&wfs_instance_id=<n° SATAC>) : la fiche du jour s'ouvre avec
//   l'avis, le plan de situation et le dossier de la Ville de Neuchâtel quand ils existent. Les liens enregistrés à la collecte
//   (lien_avis, lien_plan, lien_dossier) ne servent qu'à savoir ce qu'il y a : leurs identifiants changent chaque jour (un lien
//   du 6.11 répond 404 le 4.12).
// - Genève : la fiche SAD Consult (sans les plans, consultables seulement à l'Office des autorisations de construire).
// - Vaud : les plans publiés par le guichet Cartobroye pour 15 communes de la Broye (pendant l'enquête seulement) ; ailleurs,
//   pas de lien : jamais de page de la Ville de Lausanne (même un lien demande son autorisation écrite) ni prestations.vd.ch.
// - simap et Valais : rien ici, le lien officiel existant reste (« Avis officiel »).

export type DossierOfficiel = {
  /** L'adresse à ouvrir dans un nouvel onglet ; null : rien à ouvrir en ligne, seule la phrase d'aide est dite. */
  adresse: string | null;
  libelle: string;
  /** Ce que la personne trouvera, en une phrase honnête. */
  aide: string;
  /** Une mise en garde sur l'usage des plans (cartouche qui interdit l'IA, reproduction soumise à autorisation). */
  prudence?: string;
  /** Le bouton mène à des plans que la personne peut télécharger elle-même (le cadre de dépôt le dit). */
  plansEnLigne: boolean;
  /** Un numéro à copier quand la page ne se remplit pas d'elle-même. */
  numeroACopier?: string;
};

export type ProjetPourDossier = {
  source: string;
  source_ref: string;
  commune: string | null;
  inquiry_end: string | null;
  raw: unknown;
  /** Le lien « Avis officiel » déjà montré par la page : pas de second bouton vers la même fiche (Genève). */
  official_url?: string | null;
};

const LIBELLE = "Ouvrir le dossier officiel";

export const FR_ENQUETES = "https://www.fr.ch/dime/seca/mises-a-lenquete-publique-des-demandes-de-permis-de-construire";
export const SITN_GEOPORTAIL = "https://sitn.ne.ch/theme/amenagement_territoire";
const SITN_COUCHE = "at034_autorisation_construire_pendant";
const SITN_GROUPE = "gp_at_autorisations_construire";
export const SAD_CONSULT = "https://app2.ge.ch/sadconsult/dossier";
export const CARTOBROYE_PDC = "https://map.cartobroye.ch/PDC";

/** N° FRIAC : « 2026-1-01678-S » (année, district, numéro, procédure). */
const FRIAC_RE = /^(\d{4})-(\d{1,2})-(\d{1,6})-([A-Z])$/;
/** N° SATAC (Neuchâtel) et n° CAMAC (Vaud) : des chiffres seulement. */
const CHIFFRES_RE = /^\d{1,9}$/;
/** Dossier genevois : « DD 123456/1 », « APA 348949/1 », « M 1234/2 ». */
const DOSSIER_GE_RE = /^([A-Z]{1,4}) (\d{1,9})\/(\d{1,3})$/;

/** Les communes dont le guichet Cartobroye (AISTBV) publie les plans d'enquête (docs/sources.md, 4.12.2026). */
const COMMUNES_CARTOBROYE = [
  "Champtauroz",
  "Chavannes-sur-Moudon",
  "Chêne-Pâquier",
  "Chevroux",
  "Grandcour",
  "Hermenches",
  "Lovatens",
  "Lucens",
  "Missy",
  "Montanaire",
  "Rossenges",
  "Valbroye",
  "Villars-le-Comte",
  "Villarzel",
  "Vucherens",
];

/** « Chêne-Pâquier », « chene paquier » et « CHÊNE-PÂQUIER (VD) » se comparent pareil. */
function cle(commune: string) {
  return commune
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s*\((?:vd|fr|ne|ge)\)\s*$/i, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim();
}

const CARTOBROYE = new Set(COMMUNES_CARTOBROYE.map(cle));

export function communeCartobroye(commune: string | null | undefined) {
  return Boolean(commune && CARTOBROYE.has(cle(commune)));
}

/** L'enquête est finie : son dernier jour est passé (jour civil en Suisse, AAAA-MM-JJ). */
function finie(projet: ProjetPourDossier, jour: string) {
  return Boolean(projet.inquiry_end && projet.inquiry_end < jour);
}

function champ(raw: unknown, nom: string): string | null {
  const v = raw && typeof raw === "object" ? (raw as Record<string, unknown>)[nom] : null;
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : null;
}

/** « de Valbroye », « d'Aubonne », « d'Yverdon-les-Bains » ; sans commune : « de la commune ». */
function deCommune(commune: string | null) {
  if (!commune) return "de la commune";
  return /^[aeiouyàâéèêîôûAEIOUYÀÂÉÈÊÎÔÛ]/.test(commune) ? `d'${commune}` : `de ${commune}`;
}

/** Deux adresses qui mènent à la même page (même hôte, même chemin, sans tenir compte d'une barre finale ni de la casse de l'hôte). */
function memeAdresse(a: string | null | undefined, b: string) {
  if (!a) return false;
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.protocol === y.protocol && x.host === y.host && decodeURI(x.pathname).replace(/\/+$/, "") === decodeURI(y.pathname).replace(/\/+$/, "");
  } catch {
    return false;
  }
}

function communeLisible(commune: string | null) {
  const c = commune?.replace(/\s+/g, " ").trim();
  return c && c.length <= 60 ? c : null;
}

function fribourg(projet: ProjetPourDossier, jour: string): DossierOfficiel | null {
  if (finie(projet, jour)) {
    return {
      adresse: null,
      libelle: LIBELLE,
      aide: `L'enquête est finie depuis le ${jourMois(projet.inquiry_end)} : Fribourg ne montre plus le dossier en ligne. Il se demande à la commune.`,
      plansEnLigne: false,
    };
  }
  const aide = "Le dossier complet, plans compris, pendant la durée de l'enquête. Fribourg demande une vérification avant d'ouvrir la fiche.";
  // Mentions légales de fr.ch : « Toute reproduction est subordonnée à l'autorisation écrite préalable du détenteur des droits. »
  const prudence = "Les plans téléchargés servent à préparer votre propre devis : ne les transmettez pas à d'autres (fr.ch soumet toute reproduction à une autorisation).";
  const friac = projet.source_ref.trim().match(FRIAC_RE) ? projet.source_ref.trim() : (champ(projet.raw, "friac")?.trim().match(FRIAC_RE)?.[0] ?? null);
  if (friac) return { adresse: `${FR_ENQUETES}?${new URLSearchParams({ dossier_number: friac })}`, libelle: LIBELLE, aide, prudence, plansEnLigne: true };
  // Un avis sans n° FRIAC (référence de secours « FO-… ») : la liste de la commune, où le dossier se reconnaît à son objet.
  // ?commune=<nom> vérifié sur la page publique le 4.12.2026 : un nom de la liste se remplit et la recherche part ; un nom
  // inconnu est ignoré (champ vide, rien cherché) : la phrase nomme donc toujours la commune à chercher.
  const commune = communeLisible(projet.commune);
  return {
    adresse: commune ? `${FR_ENQUETES}?${new URLSearchParams({ commune })}` : FR_ENQUETES,
    libelle: LIBELLE,
    aide: `${commune ? `Cherchez la commune « ${commune} »` : "Cherchez la commune du chantier"} : l'avis n'a pas de n° FRIAC, le dossier se reconnaît à son objet. ${aide}`,
    prudence,
    plansEnLigne: true,
  };
}

function neuchatel(projet: ProjetPourDossier, jour: string): DossierOfficiel | null {
  const satac = champ(projet.raw, "instance_id")?.trim() ?? projet.source_ref.trim();
  if (!CHIFFRES_RE.test(satac)) return null;
  if (finie(projet, jour)) {
    return {
      adresse: null,
      libelle: LIBELLE,
      aide: `L'enquête est finie depuis le ${jourMois(projet.inquiry_end)} : le dossier n'est plus en ligne. Les plans se consultent à la commune.`,
      plansEnLigne: false,
    };
  }
  const adresse = `${SITN_GEOPORTAIL}?${new URLSearchParams({
    wfs_layer: SITN_COUCHE,
    wfs_instance_id: satac,
    [`tree_group_layers_${SITN_GROUPE}`]: SITN_COUCHE,
  })}`;
  const dossierVille = /satac3_dossiers/.test(champ(projet.raw, "lien_dossier") ?? "");
  const planSituation = /doctype=plan/.test(champ(projet.raw, "lien_plan") ?? "");
  const aide = dossierVille
    ? "Le dossier de la Ville de Neuchâtel, plans compris, pendant la durée de l'enquête : dans la fiche qui s'ouvre, « Dossier de sanction », puis une vérification."
    : planSituation
      ? "Le plan de situation et l'avis, dans la fiche qui s'ouvre. Les plans de l'architecte se consultent à la commune."
      : "L'avis, dans la fiche qui s'ouvre, sans les plans : ils se consultent à la commune.";
  return { adresse, libelle: LIBELLE, aide, plansEnLigne: dossierVille };
}

function geneve(projet: ProjetPourDossier): DossierOfficiel | null {
  const m = projet.source_ref.replace(/\s+/g, " ").trim().match(DOSSIER_GE_RE);
  if (!m) return null;
  const adresse = `${SAD_CONSULT}/${m[1]}/${m[2]}/${m[3]}`;
  const surLOAC = "À Genève, les plans se consultent à l'Office des autorisations de construire.";
  // Le lien « Avis officiel » de la page (en-tête et « Détails de l'avis ») mène déjà à cette fiche : pas de second bouton.
  if (memeAdresse(projet.official_url, adresse)) {
    return { adresse: null, libelle: LIBELLE, aide: `La fiche du dossier, sans les plans, s'ouvre par « Avis officiel » (en haut à droite). ${surLOAC}`, plansEnLigne: false };
  }
  return { adresse, libelle: LIBELLE, aide: `La fiche du dossier, sans les plans. ${surLOAC}`, plansEnLigne: false };
}

function vaud(projet: ProjetPourDossier, jour: string): DossierOfficiel | null {
  const commune = communeLisible(projet.commune);
  const camac = projet.source_ref.trim();
  const broye = communeCartobroye(projet.commune) && CHIFFRES_RE.test(camac);
  if (finie(projet, jour)) {
    return {
      adresse: null,
      libelle: LIBELLE,
      aide: `L'enquête est finie depuis le ${jourMois(projet.inquiry_end)}${broye ? " : les plans ne sont plus en ligne" : ""}. Le dossier se demande au greffe ${deCommune(commune)}.`,
      plansEnLigne: false,
    };
  }
  if (!broye) return { adresse: null, libelle: LIBELLE, aide: `À Vaud, le dossier se consulte au greffe ${deCommune(commune)} pendant l'enquête.`, plansEnLigne: false };
  return {
    adresse: `${CARTOBROYE_PDC}/${camac}_arch.pdf`,
    libelle: "Ouvrir les plans de l'enquête",
    aide: "Les plans de l'architecte, publiés par le guichet de la Broye (Cartobroye) pendant la durée de l'enquête.",
    // Un plan de l'essai du 4.12.2026 portait « L'utilisation d'application avec IA sur ce document est interdite ».
    prudence: "Regardez le cartouche du plan : s'il interdit l'usage de l'intelligence artificielle, ne le déposez pas ici ; saisissez les postes vous-même.",
    plansEnLigne: true,
  };
}

/** La page publique du dossier chez l'autorité, à ouvrir par une personne ; rien pour simap, le Valais ou un numéro illisible. */
export function dossierOfficiel(projet: ProjetPourDossier, jour: string): DossierOfficiel | null {
  switch (projet.source) {
    case "fr_fo":
      return fribourg(projet, jour);
    case "ne_sitn":
      return neuchatel(projet, jour);
    case "ge_sitg":
      return geneve(projet);
    case "vd_camac":
      return vaud(projet, jour);
    default:
      return null;
  }
}
