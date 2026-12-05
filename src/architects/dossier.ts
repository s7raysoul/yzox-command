// La recherche complète d'un bureau (« Tout chercher sur ce bureau », v4.13 ; demande du patron : « quand je clique, ça
// lance une recherche […] toutes les informations sur le bureau : les parts sociales, les projets en cours, le numéro de
// téléphone, le mail ») : un seul geste, tout se remplit.
//
// Déroulé (chercherToutSurLeBureau) :
//   1. l'étape sans IA (src/architects/adresse-evidente.ts), gratuite, s'il manque une coordonnée ;
//   2. le registre du commerce ouvert (LINDAS, src/architects/registre.ts), lu par le CODE, gratuitement : raison sociale,
//      forme, adresse, but (par le n° IDE de la fiche, sinon par son nom s'il ne désigne qu'une entreprise) ;
//   3. la recherche complète par l'IA (recherche web + lecture de page, PORTEE_COMPLETE), réservée sur le plafond (ligne
//      « complete » au registre des recherches), qui rend un rapport strict (report_bureau) : coordonnées, registre (capital,
//      date d'inscription, personnes avec leur fonction et leurs parts), bureau (taille, spécialités, réalisations), non trouvé ;
//      chaque information avec la page où elle a été lue ;
//   4. le rapport est validé strictement (donnée hostile possible : formes, longueurs, adresses http(s) publiques, sites
//      interdits écartés ; JAMAIS le domicile ni la commune d'origine d'une personne) ;
//   5. ses coordonnées passent par la vérification de toujours (verifierLeRapport) : écrites si vérifiées, sinon proposées ;
//   6. le dossier est gardé (architectes_dossiers) avec ses sources, sa date et son coût ; le solde dit le coût réel.
// Une fiche qui n'est pas un bureau : seulement l'activité professionnelle (son bureau, ses coordonnées professionnelles) ;
// aucune personne du registre n'est gardée. Les associés et gérants d'un bureau viennent du registre public, s'affichent avec
// leur source, ne créent aucune fiche et ne sont pas cherchés à leur tour.

import type Anthropic from "@anthropic-ai/sdk";
import { IA_PAS_BRANCHEE } from "@/lib/ia";
import { adressesEvidentes, chercherSansIA, nomDePersonneSeul, type ResultatSansIA } from "./adresse-evidente";
import {
  CONSIGNE_SYSTEME,
  chercherCoordonnees,
  DELAI_SERVICE_MS,
  EchecPaye,
  MODELE,
  RIEN,
  RechercheEchouee,
  SearchUnavailableError,
  attendreParDefaut,
  completerLesLettres,
  consignePour,
  consommationVide,
  coutAuPireDe,
  coutDe,
  demanderAvecPortee,
  ecrireSurLaFiche,
  enregistrerPropositions,
  enregistrerSansIA,
  fusionner,
  lirePageAvecAdresseParDefaut,
  preparerLaFiche,
  resultatDe,
  solder,
  sourcesEcrites,
  verificationSansIA,
  verifierLeRapport,
  type Admin,
  type Consommation,
  type Dependances,
  type Ecrit,
  type Essais,
  type FichePrete,
  type Portee,
  type RaisonRefus,
  type Rapport,
  type ResultatRecherche,
  type Solde,
  type Verification,
} from "./coordonnees";
import { code } from "./motifs";
import { phraseDesEssais } from "./phrases";
import { localityOf, searchKey } from "./normalize";
import { FORME_INDIVIDUELLE, adresseDeLEntreprise, butParUid, chercherAuRegistre, entrepriseParUid, nomSansMention, uidLisible, type Dependances as DependancesRegistre } from "./registre";
import { isSafePublicUrl } from "./safe-url";
import { sourceInterdite } from "./sites-interdits";
import { lireLaFosc, type EtatFaillite, type LectureFosc } from "./fosc";
import { morceauxDeFonction, nomDePersonne, nomsDansLeTexte, personnesDeLaFeuille } from "./personnes-registre";
import { marqueDePersonne, textePrive } from "./texte-prive";

export { textePrive };

// ——— Les bornes de la recherche complète et son coût au pire ———
// Les mêmes règles que la recherche légère (coordonnees.ts : le contrôle entre deux appels, aucune réponse de repli, la
// lecture de page sans coût en plus des jetons). Bornes (relecture du 4.12.2026) : 4 recherches web, 4 pages de 6 000 jetons
// au plus, une sortie de 16 000 jetons (effort « medium » : la réflexion compte dans la sortie), 3 appels au plus.
// La réserve compte la RELECTURE : dans un même appel, le modèle relit tout ce qui précède à chaque étape (une étape par
// recherche ou page, plus la dernière). Au pire, le premier appel fait ses 8 outils dans l'ordre le plus cher (les
// recherches d'abord), avec une consigne de 16 000 jetons et des résultats de recherche de 15 000 jetons chacun :
// entreeAuPirePremierAppel. Mesuré à l'essai payant du 4.12.2026 : un appel sans outil a lu 10 670 jetons (consigne, fiche et
// définitions des outils), un appel avec une recherche 34 321 (soit un résultat d'environ 13 000 jetons) ; la consigne a
// grandi depuis (étapes obligatoires, publications de la Feuille officielle). Ce sont des mesures, pas des bornes publiées. Les appels suivants (reprise, relance) relisent
// toute la conversation une fois de plus : la marge « entree ».
// Coût au pire (Sonnet 5.5), voir coutAuPireComplet : 2,484 $ (affichés 2,49 $) : (658 000 × 2 $ + 16 000 × 10 $) + 2 × (162 000 × 2 $ + 16 000 × 10 $),
// divisé par 1 000 000, + 4 × 0,01 $ (dossier.test.ts). 1,64 $ avant (effort « low », consigne et résultats estimés à 10 000).

/** La consigne (système et fiche), et un résultat de recherche web au plus (hypothèse : filtré par le service). */
export const CONSIGNE_AU_PIRE = 16_000;
export const RECHERCHE_AU_PIRE = 15_000;

/**
 * L'entrée au pire du premier appel, relecture comprise : la somme des contextes relus à chaque étape, les recherches d'abord
 * (les plus lourdes), puis les pages, plus la sortie déjà écrite relue d'une étape à l'autre.
 */
export function entreeAuPirePremierAppel(recherches: number, pages: number, contenuPage: number, sortie: number): number {
  const ajouts = [...Array(recherches).fill(RECHERCHE_AU_PIRE), ...Array(pages).fill(contenuPage)];
  const etapes = ajouts.length + 1;
  let contexte = CONSIGNE_AU_PIRE;
  let total = 0;
  for (let i = 0; i < etapes; i++) {
    total += contexte + Math.round((sortie * i) / etapes);
    contexte += ajouts[i] ?? 0;
  }
  return total;
}

const texteOuNull = { anyOf: [{ type: "string" }, { type: "null" }] };
const entierOuNull = { anyOf: [{ type: "integer" }, { type: "null" }] };
const typeSource = { anyOf: [{ type: "string", enum: ["site_du_bureau", "annuaire_professionnel", "autre"] }, { type: "null" }] };
const confiance = { type: "string", enum: ["haute", "moyenne", "faible"] };

/** Les sujets de « non_trouve » (liste fermée) : l'IA ne rend jamais une phrase, le code l'écrit (phraseNonTrouve). */
export const SUJETS_IA = ["email", "telephone", "site", "specialites", "taille", "realisations"] as const;
/** Les raisons de « non_trouve » (liste fermée). */
export const RAISONS_IA = ["pas_de_site", "site_sans_cette_information", "page_illisible", "rien_dans_les_recherches", "pas_cherche"] as const;
export type SujetIA = (typeof SUJETS_IA)[number];
export type RaisonIA = (typeof RAISONS_IA)[number];

/**
 * Le rapport strict de la recherche complète (sixième relecture : une liste de ce qui est PERMIS). L'IA ne rend plus rien sur
 * le registre du commerce (lu par le code seulement) ni aucune note ; elle rend les coordonnées, et l'activité du bureau sous
 * des formes fermées : une taille en nombres, des spécialités courtes, des réalisations (titre, commune, année en nombre), et
 * pour « non_trouve » un sujet et une raison pris dans des listes. Le service refuse un schéma strict qui a plus de 16 champs
 * « ou null » : ici 11 (7 dans « coordonnees », taille_min, taille_max, source_url, annee) ; un essai les compte.
 */
export const OUTIL_DOSSIER = {
  name: "report_bureau",
  description:
    "Rapporte les coordonnées professionnelles du bureau et son activité (taille, spécialités, réalisations). À appeler une seule fois, à la fin, même quand presque rien n'a été trouvé.",
  strict: true,
  input_schema: {
    type: "object" as const,
    additionalProperties: false,
    required: ["coordonnees", "bureau", "non_trouve"],
    properties: {
      coordonnees: {
        type: "object",
        additionalProperties: false,
        required: ["email", "email_source_url", "email_source_type", "email_confidence", "telephone", "telephone_source_url", "telephone_source_type", "telephone_confidence", "website", "coordonnees_privees"],
        properties: {
          email: { ...texteOuNull, description: "E-mail professionnel lu tel quel sur une page, sinon null." },
          email_source_url: texteOuNull,
          email_source_type: typeSource,
          email_confidence: confiance,
          telephone: { ...texteOuNull, description: "Téléphone professionnel lu tel quel sur une page, sinon null." },
          telephone_source_url: texteOuNull,
          telephone_source_type: typeSource,
          telephone_confidence: confiance,
          website: { ...texteOuNull, description: "Page d'accueil officielle, sinon null." },
          coordonnees_privees: { type: "boolean" },
        },
      },
      bureau: {
        type: "object",
        additionalProperties: false,
        required: ["taille_min", "taille_max", "specialites", "source_url", "realisations"],
        properties: {
          taille_min: { ...entierOuNull, description: "Le nombre de personnes du bureau s'il est écrit (ou le bas d'une fourchette), sinon null." },
          taille_max: { ...entierOuNull, description: "Le haut de la fourchette, sinon null." },
          specialites: { type: "array", items: { type: "string" }, description: "Dix au plus : des libellés courts (« logement », « rénovation »), sans chiffre ni ponctuation." },
          source_url: { ...texteOuNull, description: "La page où la taille et les spécialités ont été lues." },
          realisations: {
            type: "array",
            description: "3 à 5 réalisations ou projets du bureau.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["titre", "lieu", "annee", "source_url"],
              properties: {
                titre: { type: "string", description: "80 caractères au plus ; jamais le nom d'une personne." },
                lieu: { type: "string", description: "La commune, sinon une chaîne vide." },
                annee: { ...entierOuNull, description: "L'année, sinon null." },
                source_url: { type: "string" },
              },
            },
          },
        },
      },
      non_trouve: {
        type: "array",
        description: "Ce qui n'a pas été trouvé : un sujet et une raison, pris dans leurs listes (aucune phrase).",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["sujet", "raison"],
          properties: { sujet: { type: "string", enum: [...SUJETS_IA] }, raison: { type: "string", enum: [...RAISONS_IA] } },
        },
      },
    },
  },
};

const RECHERCHES_COMPLETE = 4;
const PAGES_COMPLETE = 4;
const CONTENU_PAGE_COMPLETE = 6_000;
// Effort « medium » (v4.13, après l'essai payant) : la réflexion compte dans la sortie ; 16 000 jetons par appel au plus (8 000
// à l'effort « low »), pour que le rapport ne soit pas coupé après les quatre étapes.
const SORTIE_COMPLETE = 16_000;
const ENTREE_PREMIER = entreeAuPirePremierAppel(RECHERCHES_COMPLETE, PAGES_COMPLETE, CONTENU_PAGE_COMPLETE, SORTIE_COMPLETE);

export const PORTEE_COMPLETE: Portee = {
  tours: 3,
  recherches: RECHERCHES_COMPLETE,
  pages: PAGES_COMPLETE,
  contenuPage: CONTENU_PAGE_COMPLETE,
  sortie: SORTIE_COMPLETE,
  entreePremier: ENTREE_PREMIER,
  // Un appel suivant relit toute la conversation une fois : la consigne, les 4 recherches, les 4 pages, la sortie, et sa marge.
  entree: CONSIGNE_AU_PIRE + RECHERCHES_COMPLETE * RECHERCHE_AU_PIRE + PAGES_COMPLETE * CONTENU_PAGE_COMPLETE + 2 * SORTIE_COMPLETE + 30_000,
  outil: OUTIL_DOSSIER as unknown as Anthropic.Tool,
  effort: "medium",
};

/** Le coût au pire d'une recherche complète (réservé sur le plafond avant de partir). */
export function coutAuPireComplet(modele = MODELE): number {
  return coutAuPireDe(PORTEE_COMPLETE, modele);
}

/**
 * Les règles de la recherche légère reprises telles quelles (sites interdits, coordonnées lues en toutes lettres, personnes,
 * contenu des pages = donnée), sans ses bornes, son ordre de lecture ni sa fin (remplacés par les étapes obligatoires).
 */
const REGLES_DES_COORDONNEES = CONSIGNE_SYSTEME.split("\n")
  .filter((l) => l.startsWith("- "))
  .filter((l) => !/^- Fais au plus|^- D'abord le site officiel|^- Ensuite seulement|^- Termine toujours/.test(l))
  .join("\n");

export const CONSIGNE_COMPLETE = `Tu fais la recherche complète sur un bureau d'architecture en Suisse : ses coordonnées professionnelles et ce que le bureau montre de lui-même (taille, spécialités, réalisations). Une entreprise de construction souhaite le connaître avant de le contacter au sujet d'un projet. Le registre du commerce est lu par l'application elle-même : ne le cherche pas, et ne rapporte rien sur les personnes (associés, gérants, collaborateurs).

Tes moyens : 4 recherches web (web_search) et 4 pages ouvertes (web_fetch) au plus. Utilise-les : une recherche complète qui rend un rapport sans avoir rien ouvert est un échec.

Étapes OBLIGATOIRES, dans cet ordre, quoi que l'application ait déjà trouvé :
1. Coordonnées : s'il manque le site, l'e-mail ou le téléphone, trouve le site officiel du bureau et ouvre sa page contact (ou impressum). Si la consigne dit « Les coordonnées sont déjà connues », saute seulement cette étape-ci.
2. Le bureau, TOUJOURS : ouvre son site (pages bureau, « à propos », projets ou réalisations) et note le nombre de personnes s'il est écrit, ses spécialités, et 3 à 5 réalisations ou projets (titre, commune, année), chacun avec sa page.
3. Seulement ensuite : le rapport (report_bureau).
Ne rends jamais le rapport sans avoir fait l'étape 2. Ce qui n'a pas été trouvé va dans « non_trouve » : un sujet et une raison, pris dans leurs listes, sans aucune phrase.

Règles :
${REGLES_DES_COORDONNEES}
- Pour les coordonnées, après le site du bureau seulement : les annuaires professionnels (SIA, REG, associations cantonales d'architectes) et les pages publiques professionnelles.
- Les coordonnées vont dans « coordonnees », avec ces règles ; une coordonnée déjà connue est rapportée à null.
- Taille : un nombre entier de personnes (taille_min), ou une fourchette (taille_min et taille_max), seulement s'il est écrit ; sinon null.
- Spécialités : dix au plus, des libellés courts, sans chiffre ni ponctuation.
- Réalisations : un titre court (80 caractères au plus), la commune, l'année en chiffres ; jamais le nom d'une personne.
- Chaque information a l'adresse de la page où tu l'as lue ; ne devine jamais.
- Termine toujours par un appel à report_bureau.`;

// ——— Le dossier validé ———

export type PersonneDuRegistre = { nom: string; fonction: string; parts: string | null; signature: string | null; source: string };
export type Realisation = { titre: string; lieu: string | null; annee: number | null; source: string };

/** Ce que l'application a lu elle-même au registre ouvert (LINDAS) et à la Feuille officielle (fosc.ts). */
export type Officiel = {
  ide: string | null;
  raison: string | null;
  forme: string | null;
  /** L'adresse complète pour une société ; la localité seule pour une entreprise individuelle. */
  adresse: string | null;
  but: string | null;
  source: string | null;
  /** Lu par le code dans la Feuille officielle : chaque information avec SA publication. */
  feuille?: FeuilleDuDossier | null;
};

/**
 * Le dossier gardé (architectes_dossiers.rapport), version 2 (sixième relecture) : le registre vient SEULEMENT du code (registre
 * ouvert, Feuille officielle, personnes lues par personnes-registre.ts) ; l'activité vient de l'IA sous des formes fermées ;
 * aucune note, aucune phrase de l'IA. Écrit et relu par la même fonction (appliquerLesRegles).
 */
export type Dossier = {
  version: 2;
  registre: {
    officiel: Officiel | null;
    /** Les personnes lues par le code dans la Feuille officielle (nom, fonction, parts, signature, publication). */
    personnes: PersonneDuRegistre[];
    /** Les personnes citées par les publications lues (valables ou non) : « cités, pas repris » se dit si aucune ne l'est. */
    personnesCitees: number;
  };
  bureau: { taille: { min: number; max: number } | null; specialites: string[]; source: string | null; realisations: Realisation[] };
  /** Ce que l'IA n'a pas trouvé : un sujet et une raison ; la phrase est écrite par le code (phraseNonTrouve). */
  nonTrouve: { sujet: SujetIA; raison: RaisonIA }[];
  /** La recherche complète par l'IA a eu lieu (false : seulement le registre lu par le code et la lecture gratuite). */
  complet: boolean;
  /** Ce que la lecture gratuite du site a fait (une ligne), ou null. */
  lectureGratuite: string | null;
  /** Ce que l'application a essayé au registre (la carte le dit). */
  essaye: EssaisDuRegistre | null;
  /** Les éléments de l'IA écartés (hors forme, ou parlant d'une personne) : seulement leur nombre. */
  lignesEcartees: number;
  /** Un bureau vaudois : l'extrait cantonal n'est pas ouvert (la carte le dit). */
  vaudois: boolean;
};

/** Ce que la Feuille officielle a donné, chaque information avec la publication d'où elle vient. */
export type FeuilleDuDossier = {
  capital: { valeur: string; date: string; url: string } | null;
  inscription: { date: string; journal: string; url: string } | null;
  radiation: { date: string; url: string } | null;
  /** Le dernier événement de faillite, dit tel quel ; sans état connu (ancien dossier) : « à lire ». */
  faillite: { date: string; url: string; etat: EtatFaillite } | null;
};

/**
 * Ce que l'application a essayé au registre : « lu » ou « absent » (pas d'entrée à ce nom au registre ouvert) ; la Feuille
 * officielle « lue » (N publications), « aucune » (rien depuis 2018), « muette » (n'a pas répondu), « pas_lue » (pas de n° IDE).
 */
export type EssaisDuRegistre = { registre: EtatDuRegistre; feuille: "lue" | "aucune" | "muette" | "pas_lue"; publications: number };

export const LIMITES = { personnes: 15, realisations: 8, specialites: 10, nonTrouve: 10 };

const CONTROLE = /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;
/** Un texte du rapport, propre et borné ; vide ou pas une chaîne : null. */
function court(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(CONTROLE, " ").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
}
/** Une page source sûre : http(s), publique, jamais un site interdit ; sinon null. */
export function sourceSure(v: unknown): string | null {
  const u = court(v, 500);
  return u && /^https?:\/\//i.test(u) && isSafePublicUrl(u) && !sourceInterdite(u) ? u : null;
}

/**
 * La forme du registre (« Dupont, Jean, de Bulle, à Pully », « associé gérant, de Bulle, à Pully ») : ce qui suit la virgule
 * d'un lieu d'origine ou de domicile est retiré. Un nom sans virgule n'est jamais coupé (« Pierre de Meuron », « Anna von
 * Arx », « Jan van Dijk » : les particules font partie du nom).
 */
export function sansFormeDuRegistre(t: string): string {
  return t.replace(/,\s*(?:(?:de|du|des|à|a|au|aux|von|vom|in|aus|da|di|dal|dalla|della|del|dei|degli)\s|d['’]|originaire|domicili|ressortissant)[\s\S]*$/iu, "").trim();
}

/** Le nom d'une personne sans la forme du registre (voir sansFormeDuRegistre). */
export function nomSansLieux(nom: string): string {
  return sansFormeDuRegistre(nom);
}

/**
 * Une personne du registre, gardée seulement avec prénom et nom, fonction, parts et mode de signature, sans rien de privé :
 * le nom réduit à « Nom, Prénom », les autres champs à leurs morceaux utiles ; s'il reste un texte privé, la personne est écartée.
 */
export function personneSure(q: Record<string, unknown>, sourceDe: (v: unknown) => string | null, cleSource: string): PersonneDuRegistre | null {
  // Le nom : « Nom, Prénom » au plus ; fonction, parts, signature : seulement les morceaux qui en sont (personnes-registre.ts).
  const nomBrut = court(q.nom, 120);
  const nom = nomBrut ? nomDePersonne(sansFormeDuRegistre(nomBrut)) || null : null;
  const champ = (v: unknown) => {
    const t = court(v, 80);
    return t ? morceauxDeFonction(t) || null : null;
  };
  const fonction = champ(q.fonction);
  const parts = champ(q.parts);
  const signature = champ(q.signature);
  const source = sourceDe(q[cleSource]);
  if (!nom || !fonction || !source) return null;
  if ([nom, fonction, parts, signature].some((t) => textePrive(t))) return null;
  return { nom, fonction, parts, signature, source };
}

/**
 * Le juge des textes libres d'un dossier (cinquième relecture) : les noms de famille des personnes connues du dossier (registre
 * validé, Feuille officielle), et le compte des lignes écartées.
 */
export type Juge = { noms: string[]; ecartees: number };

/** Les noms de famille à surveiller : les mots à majuscule des noms connus (3 lettres au moins), hors mots du nom du bureau. */
export function nomsASurveiller(noms: readonly string[], nomDuBureau: string | null | undefined): string[] {
  const bureau = new Set(searchKey(nomDuBureau ?? "").split(" ").filter(Boolean));
  const mots = noms.flatMap((n) => n.split(/[\s,]+/)).filter((m) => /^\p{Lu}[\p{L}'’-]{2,}$/u.test(m) && !PARTICULE_EN_TETE.test(m) && !bureau.has(searchKey(m)));
  return [...new Set(mots)].slice(0, 60);
}
const PARTICULE_EN_TETE = /^(?:De|Du|Des|Da|Di|Del|Della|Von|Vom|Van|Der|Den|Le|La)$/;

/**
 * Un texte libre du dossier (spécialité, taille, titre de réalisation, « Pas trouvé », note) : jugé EN ENTIER, avant toute
 * coupe ; une marque de personne (marqueDePersonne) écarte la ligne entière, sans rien en garder (elle est seulement comptée).
 * Un texte libre ne parle pas d'une personne.
 */
const libre = (v: unknown, max: number, juge: Juge = { noms: [], ecartees: 0 }): string | null => {
  if (typeof v !== "string") return null;
  const entier = v.replace(CONTROLE, " ").replace(/\s+/g, " ").trim();
  if (!entier) return null;
  if (marqueDePersonne(entier, juge.noms)) {
    juge.ecartees++;
    return null;
  }
  return entier.slice(0, max);
};

// ——— Les règles du dossier : UNE fonction, pour l'écriture comme pour la relecture ———

/**
 * L'entrée des règles, brute : ce que le code a lu (registre ouvert, Feuille officielle, personnes, état des essais, lecture
 * gratuite) et ce que l'IA a rendu (« bureau », « non_trouve », sous la forme de l'outil). Tout y est revérifié.
 */
export type EntreeDuDossier = {
  officiel?: unknown;
  personnes?: unknown;
  personnesCitees?: unknown;
  bureau?: unknown;
  non_trouve?: unknown;
  complet?: unknown;
  lectureGratuite?: unknown;
  essaye?: unknown;
  lignesEcartees?: unknown;
  vaudois?: unknown;
};
export type ContexteDesRegles = { nomDuBureau?: string | null; nomsConnus?: readonly string[]; anneeEnCours?: number };

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const tableau = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const entier = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);

/** Une taille : un nombre entier de personnes (1 à 5 000), ou une fourchette de deux entiers ; sinon null. */
function tailleSure(min: unknown, max: unknown): { min: number; max: number } | null {
  const a = entier(min, 1, 5000);
  if (a === null) return null;
  const b = max === null || max === undefined ? a : entier(max, 1, 5000);
  return b !== null && b >= a ? { min: a, max: b } : null;
}

/** Une spécialité : 40 caractères au plus, sans chiffre, sans « @ », sans virgule, point-virgule ni deux-points ; puis le juge. */
function specialiteSure(v: unknown, juge: Juge): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(CONTROLE, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (t.length > 40 || /[\d@,;:]/.test(t)) {
    juge.ecartees++;
    return null;
  }
  return libre(t, 40, juge);
}

/**
 * Le lieu d'une réalisation : le sigle de canton retiré (« Pully (VD) », « Lausanne, VD ») ; lettres, espaces, tirets,
 * apostrophes, virgule, barre oblique, parenthèses (« Riaz, Bulle », « Monthey/Collombey », « Ollon (Villars) ») ; jamais de
 * chiffre ; 40 caractères au plus. Hors forme ou marqué : vide (la réalisation reste).
 */
function lieuSur(v: unknown, juge: Juge): string | null {
  if (typeof v !== "string") return null;
  const t = v
    .replace(CONTROLE, " ")
    .replace(/\s*(?:\(\s*[A-Z]{2}\s*\)|,\s*[A-Z]{2})\s*$/u, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return null;
  if (t.length > 40 || !/^\p{L}[\p{L} '’,/()-]*$/u.test(t) || marqueDePersonne(t, juge.noms)) return null;
  return t;
}

/**
 * Une réalisation : titre (80 au plus, jugé ; hors forme ou marqué : la réalisation est écartée et comptée), page sûre ; le lieu
 * (lieuSur) et l'année (1950 à l'année en cours + 5 : les projets en cours comptent) deviennent vides s'ils sont hors forme.
 */
function realisationSure(v: unknown, juge: Juge, anneeEnCours: number): Realisation | null {
  const q = objet(v);
  const titreBrut = typeof q.titre === "string" ? q.titre.replace(CONTROLE, " ").replace(/\s+/g, " ").trim() : "";
  const source = sourceSure(q.source_url);
  if (!titreBrut || titreBrut.length > 80 || !source) {
    if (titreBrut) juge.ecartees++;
    return null;
  }
  const titre = libre(titreBrut, 80, juge);
  if (!titre) return null;
  return { titre, lieu: lieuSur(q.lieu, juge), annee: entier(q.annee, 1950, anneeEnCours + 5), source };
}

/** Les sujets et raisons de « Pas trouvé » : seulement des valeurs des listes, un par sujet. */
function nonTrouveSur(v: unknown): { sujet: SujetIA; raison: RaisonIA }[] {
  const vus = new Set<string>();
  const sortie: { sujet: SujetIA; raison: RaisonIA }[] = [];
  for (const x of tableau(v)) {
    const o = objet(x);
    const sujet = SUJETS_IA.find((s) => s === o.sujet);
    const raison = RAISONS_IA.find((r) => r === o.raison);
    if (!sujet || !raison || vus.has(sujet)) continue;
    vus.add(sujet);
    sortie.push({ sujet, raison });
  }
  return sortie;
}

/** Une forme de société dans une raison sociale (« SA », « AG », « Sàrl », « GmbH », « Sagl », « SNC », coopérative, fondation…). */
const FORME_DANS_LA_RAISON =
  /(?<![\p{L}])(?:SA|AG|S\.A\.|S[àa]rl|S\.?[àa]\.?\s?r\.?l\.?|GmbH|Sagl|SNC|KLG|KG|Ltd|Inc|SCA|SCRL|soci[ée]t[ée]|coop[ée]rative|genossenschaft|fondation|stiftung|fondazione|association|verein|associazione)(?![\p{L}])/iu;

/** La localité seule d'une adresse (« Rue de l'Essai 1, 1700 Fribourg » → « Fribourg »), sans numéro. */
function localiteSeule(adresse: string | null): string | null {
  if (!adresse) return null;
  const dernier = adresse.split(",").pop()?.trim() ?? "";
  const sansNpa = dernier.replace(/^(?:CH-)?\d{4}\s+/i, "").trim();
  return sansNpa && !/\d/.test(sansNpa) ? sansNpa : null;
}

/**
 * Ce que le registre ouvert a donné, relu : des textes bornés. L'adresse complète seulement pour une société sûre (une forme
 * connue qui n'est pas « entreprise individuelle » ET une forme de société dans la raison sociale) ; sinon, la localité seule
 * (l'adresse d'une entreprise individuelle est souvent un domicile).
 */
function officielSur(v: unknown): Officiel | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const off = v as Record<string, unknown>;
  const forme = court(off.forme, 80);
  const raison = court(off.raison, 200);
  const adresse = court(off.adresse, 300);
  const societe = Boolean(forme && forme !== FORME_INDIVIDUELLE && raison && FORME_DANS_LA_RAISON.test(raison));
  return {
    ide: typeof off.ide === "string" && /^CHE-\d{3}\.\d{3}\.\d{3}$/.test(off.ide) ? off.ide : null,
    raison,
    forme,
    adresse: societe ? adresse : localiteSeule(adresse),
    but: court(off.but, 1500),
    source: sourceSure(off.source),
    feuille: feuilleLue(off.feuille),
  };
}

/**
 * La lecture gratuite du site, relue : une ligne écrite par le code, jugée comme un texte libre ; les adresses essayées ou
 * devinées qu'elle cite ne restent que si la règle actuelle des adresses devinées les produirait encore pour ce nom (un ancien
 * dossier qui citait « prenom-nom.ch » ne le montre plus).
 */
function lectureGratuiteSure(v: unknown, nomDuBureau: string | null, juge: Juge): string | null {
  const t = libre(v, 300, { noms: juge.noms, ecartees: 0 });
  if (!t) return null;
  const permises = new Set(nomDuBureau ? adressesEvidentes(nomDuBureau, { bureau: true }).map((u) => domaineDe(u)) : []);
  const encorePermise = (morceau: string) => [...morceau.matchAll(/[a-z0-9][a-z0-9.-]*\.(?:ch|com)\b/gi)].every((m) => permises.has(m[0].toLowerCase()));
  // « Le nom du bureau est celui d'une personne » ne reste que si la règle actuelle le dit encore (« A Carré Architecture » non).
  const encorePersonne = nomDuBureau ? nomDePersonneSeul(nomDuBureau) : false;
  const phrases = t
    .split(/(?<=\.)\s+(?=\p{Lu})/u)
    .filter((ph) => !/^(?:Adresses? du site essayées?|Site trouvé d'après le nom)/.test(ph) || encorePermise(ph))
    .filter((ph) => !/^Le nom du bureau est celui d'une personne/.test(ph) || encorePersonne);
  return phrases.join(" ").trim() || null;
}

/**
 * Les règles du dossier (sixième relecture) : une liste de ce qui est PERMIS. Le registre ne vient que du code ; l'activité de
 * l'IA n'entre que sous ses formes (taille en nombres, spécialités courtes, réalisations, sujets et raisons) ; les textes
 * permis passent encore le juge des marques de personne (second rideau). Tout ce qui est hors forme est écarté en entier et
 * compté. La MÊME fonction écrit un dossier (chercherToutSurLeBureau) et le relit (dossierLu) : un dossier ne peut rien afficher
 * que la version actuelle n'aurait pas écrit.
 */
export function appliquerLesRegles(e: EntreeDuDossier, ctx: ContexteDesRegles = {}): Dossier {
  const officiel = officielSur(e.officiel);
  const personnes = tableau(e.personnes)
    .map((p) => personneSure(objet(p), sourceSure, "source"))
    .filter((p): p is PersonneDuRegistre => p !== null)
    .slice(0, LIMITES.personnes);
  const citees = Math.max(personnes.length, entier(e.personnesCitees, 0, 500) ?? 0);
  const nomDuBureau = ctx.nomDuBureau ?? officiel?.raison ?? null;
  const juge: Juge = { noms: nomsASurveiller([...personnes.map((p) => p.nom), ...(ctx.nomsConnus ?? [])], nomDuBureau), ecartees: 0 };
  const bur = objet(e.bureau);
  const source = sourceSure(bur.source_url);
  const anneeEnCours = ctx.anneeEnCours ?? new Date().getFullYear();
  const specialites = tableau(bur.specialites)
    .map((s) => specialiteSure(s, juge))
    .filter((s): s is string => Boolean(s))
    .slice(0, LIMITES.specialites);
  const realisations = tableau(bur.realisations)
    .map((r) => realisationSure(r, juge, anneeEnCours))
    .filter((r): r is Realisation => r !== null)
    .slice(0, LIMITES.realisations);
  const taille = tailleSure(bur.taille_min, bur.taille_max);
  // Sans page source, la taille et les spécialités ne sont pas gardées : elles sont comptées comme écartées.
  if (!source) juge.ecartees += specialites.length + (taille ? 1 : 0);
  const dejaEcartees = entier(e.lignesEcartees, 0, 100) ?? 0;
  return {
    version: 2,
    registre: { officiel, personnes, personnesCitees: citees },
    bureau: { taille: source ? taille : null, specialites: source ? specialites : [], source, realisations },
    nonTrouve: nonTrouveSur(e.non_trouve),
    complet: e.complet === true,
    lectureGratuite: lectureGratuiteSure(e.lectureGratuite, nomDuBureau, juge),
    essaye: essaisLus(e.essaye),
    lignesEcartees: Math.min(100, dejaEcartees + juge.ecartees),
    vaudois: e.vaudois === true,
  };
}

/** Le rapport de l'IA, validé strictement : les coordonnées (au format de la recherche légère) et son activité ; ou le défaut. */
export function validerDossier(
  x: unknown,
  { bureau, nomDuBureau = null, nomsConnus = [] }: { bureau: boolean; nomDuBureau?: string | null; nomsConnus?: readonly string[] },
): { coordonnees: Rapport; entree: EntreeDuDossier; dossier: Dossier } | { erreur: string } {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return { erreur: "le rapport n'est pas un objet" };
  const o = x as Record<string, unknown>;
  const c = objet(o.coordonnees);
  const type = (v: unknown) => (v === "site_du_bureau" || v === "annuaire_professionnel" || v === "autre" ? v : null);
  const conf = (v: unknown) => (v === "haute" || v === "moyenne" ? v : "faible");
  const coordonnees: Rapport = {
    email: court(c.email, 254),
    email_source_url: sourceSure(c.email_source_url),
    email_source_type: type(c.email_source_type),
    email_confidence: conf(c.email_confidence),
    telephone: court(c.telephone, 40),
    telephone_source_url: sourceSure(c.telephone_source_url),
    telephone_source_type: type(c.telephone_source_type),
    telephone_confidence: conf(c.telephone_confidence),
    website: sourceSure(c.website),
    coordonnees_privees: c.coordonnees_privees === true,
    // Aucune note de l'IA n'est gardée (ni dans le dossier, ni dans le résultat de la tâche).
    note: "",
  };
  // Seuls « bureau » et « non_trouve » entrent ; tout le reste du rapport (registre, personnes, note…) est ignoré. Une fiche qui
  // n'est pas un bureau n'a pas d'activité gardée.
  const entree: EntreeDuDossier = bureau ? { bureau: o.bureau, non_trouve: o.non_trouve, complet: true } : { complet: true };
  return { coordonnees, entree, dossier: appliquerLesRegles(entree, { nomDuBureau, nomsConnus }) };
}

/**
 * Toutes les pages sources d'un dossier (pour la colonne sources), sans doublon. Des coordonnées, seulement les pages de
 * celles qui ont été écrites sur la fiche ou proposées (« à vérifier ») : jamais la page d'une coordonnée refusée.
 */
export function sourcesDuDossier(d: Dossier, pagesDesCoordonnees: readonly string[] = []): string[] {
  const s = [
    d.registre.officiel?.source,
    d.registre.officiel?.feuille?.capital?.url,
    d.registre.officiel?.feuille?.inscription?.url,
    d.registre.officiel?.feuille?.radiation?.url,
    d.registre.officiel?.feuille?.faillite?.url,
    ...d.registre.personnes.map((p) => p.source),
    d.bureau.source,
    ...d.bureau.realisations.map((r) => r.source),
    ...pagesDesCoordonnees,
  ].filter((x): x is string => Boolean(x));
  return [...new Set(s)].slice(0, 80);
}

// ——— Le registre lu par le code ———

/**
 * Ce que le registre ouvert a dit : « lu » ; « absent » (pas d'entrée à ce nom ou à ce n° IDE) ; « plusieurs » (plusieurs
 * entreprises à ce nom dans la localité : aucune n'est choisie) ; « muet » (le registre n'a pas répondu) ; « sans_localite »
 * (pas cherché : la fiche n'a ni n° IDE, ni canton, ni localité).
 */
export type EtatDuRegistre = "lu" | "absent" | "plusieurs" | "muet" | "sans_localite" | "sans_canton";
export type LectureRegistre = { officiel: Dossier["registre"]["officiel"]; etat: EtatDuRegistre };

/** Le registre ouvert, lu par le code : par le n° IDE de la fiche, sinon par son nom s'il ne désigne qu'une entreprise du canton. */
export async function lireLeRegistre(
  f: { name: string; canton: string | null; address?: string | null; source_nom?: string | null; source_id?: string | null },
  deps: DependancesRegistre = {},
): Promise<LectureRegistre> {
  try {
    let uid = f.source_nom === "zefix" && f.source_id && /^CHE\d{9}$/.test(f.source_id) ? f.source_id : null;
    let e = uid ? await entrepriseParUid(uid, deps) : null;
    if (e === "muet") return { officiel: null, etat: "muet" };
    // Par le nom : seulement si le nom ne désigne qu'une entreprise du canton ET que sa localité est celle de la fiche (sinon :
    // par le n° IDE seulement).
    // La localité de la fiche, sans un morceau de code postal collé devant (« 17 Fribourg », « CH-1700Fribourg »).
    const localiteFiche = searchKey(localityOf(f.address ?? null) ?? "")
      .replace(/^(?:ch\s*)?[\d\s]+/, "")
      .trim();
    if (!uid) {
      if (!localiteFiche) return { officiel: null, etat: "sans_localite" };
      // Sans canton (ou un canton illisible) mais avec une localité : la recherche par le nom se fait dans les quatre cantons de
      // l'application, avec la même exigence (un seul bureau à ce nom ET dans cette localité).
      const canton = f.canton && /^[A-Z]{2}$/.test(f.canton) ? f.canton : null;
      const r = await chercherAuRegistre(f.name, canton ? { canton: canton as never } : { romandie: true }, deps);
      if (r.etat === "muet") return { officiel: null, etat: "muet" };
      const lues = r.etat === "ok" ? r.entreprises : [];
      const cle = searchKey(nomSansMention(f.name));
      const memes = lues.filter((x) => searchKey(nomSansMention(x.nom)) === cle && searchKey(x.localite ?? "") === localiteFiche);
      if (memes.length > 1) return { officiel: null, etat: "plusieurs" };
      if (memes.length === 1) {
        uid = memes[0].uid;
        e = await entrepriseParUid(uid, deps);
        if (e === "muet") return { officiel: null, etat: "muet" };
      }
    }
    if (!uid || !e) return { officiel: null, etat: "absent" };
    const but = await butParUid(uid, deps);
    // Une raison individuelle : son adresse peut être le domicile d'une personne ; elle n'est pas gardée (la localité seule).
    const individuelle = e.forme === FORME_INDIVIDUELLE;
    const adresse = individuelle ? (e.localite ?? null) : adresseDeLEntreprise(e);
    const source = /^https:\/\/register\.ld\.admin\.ch\//.test(e.iri) ? e.iri : null;
    return { officiel: { ide: uidLisible(uid), raison: e.nom, forme: e.forme ?? null, adresse, but, source }, etat: "lu" };
  } catch {
    return { officiel: null, etat: "muet" };
  }
}

/** Le registre ouvert, lu par le code (voir lireLeRegistre) : seulement ce qui a été lu, ou null. */
export async function registreParLeCode(
  f: { name: string; canton: string | null; address?: string | null; source_nom?: string | null; source_id?: string | null },
  deps: DependancesRegistre = {},
): Promise<Dossier["registre"]["officiel"]> {
  return (await lireLeRegistre(f, deps)).officiel;
}

/** Les libellés des sujets de « Pas trouvé ». */
const SUJETS_ECRITS: Record<SujetIA, string> = {
  email: "E-mail",
  telephone: "Téléphone",
  site: "Site",
  specialites: "Spécialités",
  taille: "Taille",
  realisations: "Réalisations",
};
/** Les phrases des raisons de « Pas trouvé ». */
const RAISONS_ECRITES: Record<RaisonIA, string> = {
  pas_de_site: "aucun site du bureau trouvé.",
  site_sans_cette_information: "pas publié sur le site du bureau.",
  page_illisible: "la page n'a pas pu être lue.",
  rien_dans_les_recherches: "rien trouvé dans les recherches.",
  pas_cherche: "pas cherché.",
};

/** Une ligne « Pas trouvé » de l'activité, écrite par le code (« Réalisations : pas publié sur le site du bureau. »). */
export function phraseNonTrouve(x: { sujet: SujetIA; raison: RaisonIA }): string {
  return `${SUJETS_ECRITS[x.sujet]} : ${RAISONS_ECRITES[x.raison]}`;
}

/** Les phrases fixes du sujet « Associés et parts », selon ce que l'application a lu à la Feuille officielle. */
export const PHRASES_ASSOCIES = [
  "Associés et parts : pas trouvés dans les publications lues.",
  "Associés et parts : cités dans les publications, pas repris.",
  "Associés et parts : aucune publication à la Feuille officielle depuis 2018.",
  "Associés et parts : la Feuille officielle n'a pas répondu.",
  "Associés et parts : pas de n° IDE connu, aucune publication lue.",
] as const;

/**
 * La phrase fixe « Associés et parts » (cinq états), ou null quand des personnes ont été reprises (elles s'affichent) ou que rien
 * n'a été essayé : lues mais aucune citée ; citées mais aucune valable ; aucune publication ; pas de réponse ; pas de n° IDE.
 */
export function phraseAssocies(d: Pick<Dossier, "registre" | "essaye">): string | null {
  if (d.registre.personnes.length > 0 || !d.essaye) return null;
  const f = d.essaye.feuille;
  if (f === "lue") return d.registre.personnesCitees > 0 ? PHRASES_ASSOCIES[1] : PHRASES_ASSOCIES[0];
  return f === "aucune" ? PHRASES_ASSOCIES[2] : f === "muette" ? PHRASES_ASSOCIES[3] : PHRASES_ASSOCIES[4];
}

/** Toutes les lignes « Pas trouvé » d'un dossier : celles du registre (écrites d'après les lectures du code), puis celles de l'IA. */
export function lignesPasTrouve(d: Dossier): string[] {
  return [d.vaudois ? EXTRAIT_VAUDOIS_PAS_OUVERT : null, phraseAssocies(d), ...d.nonTrouve.map(phraseNonTrouve)].filter((x): x is string => Boolean(x));
}

/** Le dossier gratuit : le registre lu par le code et la lecture du site, sans rien de l'IA. */
export function dossierSansIA(officiel: Dossier["registre"]["officiel"], lectureGratuite: string | null, essaye: EssaisDuRegistre | null = null): Dossier {
  return appliquerLesRegles({ officiel, lectureGratuite, essaye, complet: false });
}

/** Garde un dossier (architectes_dossiers) ; une erreur est journalisée, jamais levée. Rend vrai s'il a été gardé. */
export async function garderDossier(admin: Admin, architectId: string, rechercheId: string | null, coutUsd: number, dossier: Dossier, pagesDesCoordonnees: readonly string[] = []): Promise<boolean> {
  const { error } = await admin.from("architectes_dossiers").insert({
    architect_id: architectId,
    recherche_id: rechercheId,
    cout_usd: Math.min(100, Math.max(0, coutUsd)),
    rapport: dossier as never,
    sources: sourcesDuDossier(dossier, pagesDesCoordonnees),
  });
  if (error) console.error("Recherche complète : le dossier n'a pas pu être gardé", { architectId, code: error.code ?? null });
  return !error;
}

// ——— Le déroulé ———

export type ResultatComplet = ResultatRecherche & { complete: true; dossierGarde?: boolean; registreLu?: boolean };

/** Les dépendances de la recherche complète : celles de la recherche légère, le service pour la portée complète, le registre. */
export type DependancesCompletes = Dependances & {
  demanderComplet?: (consigne: string, systeme: string, signal?: AbortSignal) => Promise<{ rapport: unknown; consomme: Consommation }>;
  /** Le registre remplacé : ce qui a été lu (null : « absent »), ou la lecture complète avec son état. */
  registre?: (f: { name: string; canton: string | null; address?: string | null; source_nom?: string | null; source_id?: string | null }) => Promise<Dossier["registre"]["officiel"] | LectureRegistre>;
  /** La Feuille officielle suisse du commerce par n° IDE (fosc.ts). Dans un essai (registre ou service remplacés) : rien. */
  feuilleOfficielle?: (ide: string) => Promise<LectureFosc | null>;
};

/** Pour un bureau vaudois : l'extrait cantonal n'est pas ouvert (prestations.vd.ch : on n'y touche jamais). */
// Un sujet à part (« Extrait vaudois ») : la ligne de l'IA sur le registre n'est pas écartée au dédoublonnage par sujet.
export const EXTRAIT_VAUDOIS_PAS_OUVERT = "Extrait vaudois : l'extrait cantonal du registre n'est pas ouvert (prestations.vd.ch n'est jamais lu).";

/** La consigne de la recherche complète : la fiche, ce qui est déjà connu (registre lu par le code, étape sans IA). */
export function consigneComplete(p: FichePrete, restant: ("email" | "telephone")[], officiel: Dossier["registre"]["officiel"], sansIA: ResultatSansIA | null): string {
  // Ce que l'étape gratuite a déjà trouvé n'est pas redemandé (relecture) : la consigne ne demande que ce qui manque encore.
  const base = consignePour(p.f, restant.length ? restant : ["email", "telephone"], { ...(p.extras ?? {}), ...(sansIA ? { sansIA } : {}) });
  const dejaTrouve =
    restant.length === 0
      ? "Les coordonnées sont déjà connues : saute l'étape 1 et rapporte-les à null dans « coordonnees ». L'étape 2 (le bureau) reste obligatoire."
      : "";
  const connu = [
    p.f.email ? `E-mail déjà connu : ${p.f.email}` : "",
    p.f.phone ? `Téléphone déjà connu : ${p.f.phone}` : "",
    // Seulement l'identité de l'entreprise (lue par l'application), pour reconnaître son site ; rien sur les personnes.
    officiel ? `Entreprise (registre du commerce, déjà lu par l'application) : ${[officiel.raison, officiel.forme, officiel.adresse].filter(Boolean).join(", ")}` : "",
  ].filter(Boolean);
  return [base, dejaTrouve, ...connu, "Recherche complète demandée : fais les étapes 1 à 3 de tes règles, dans l'ordre (étape 1 seulement s'il manque une coordonnée ; étape 2 toujours)."].filter(Boolean).join("\n");
}

/** Le domaine d'une adresse de site, sans « www. ». */
function domaineDe(url: string): string {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Un montant « 1,20 $ ». */
const usd = (n: number) => `${(Math.round(n * 100) / 100).toFixed(2).replace(".", ",")} $`;

/** Une réserve affichée : arrondie au centime SUPÉRIEUR (2,484 $ → 2,49 $), pour que « il reste 2,48 $ » ne semble jamais suffire. */
export function reserveAffichee(n: number): number {
  return Math.ceil(Math.round(n * 1e6) / 1e4) / 100;
}

/**
 * Ce que le plafond permet pour une recherche complète, en une phrase (fiche, avant l'appui ; message après un refus) :
 *   - plafond à 0 : « Le plafond du mois est à 0 $ : la recherche complète par l'IA ne part pas tant qu'il n'est pas réglé. » ;
 *   - reste insuffisant : « Il reste 1,20 $ ce mois sur un plafond de 5,00 $ : la recherche complète demande jusqu'à 2,49 $. »
 */
export function phrasePlafondComplet({ resteUsd, plafondUsd, reserveUsd }: { resteUsd: number; plafondUsd: number; reserveUsd: number }): string {
  if (!(plafondUsd > 0)) return "le plafond du mois est à 0 $ : la recherche complète par l'IA ne part pas tant qu'il n'est pas réglé.";
  // Le reste arrondi au centime inférieur, la réserve au centime supérieur : « il reste 2,48 $ … jusqu'à 2,49 $ ».
  const reste = Math.floor(Math.round(Math.max(0, resteUsd) * 1e6) / 1e4) / 100;
  return `il reste ${usd(reste)} ce mois sur un plafond de ${usd(plafondUsd)} : la recherche complète demande jusqu'à ${usd(reserveAffichee(reserveUsd))}.`;
}

/**
 * « Tout chercher sur ce bureau » : voir l'en-tête. Le solde se fait dans tous les cas (bloc finally). Lève
 * SearchUnavailableError (outil serveur refusé), EchecPaye (partie puis en échec : son coût).
 */
export async function chercherToutSurLeBureau(admin: Admin, architectId: string, deps: DependancesCompletes = {}): Promise<ResultatComplet | (ResultatRecherche & { pasUnBureau: true })> {
  const p = await preparerLaFiche(admin, architectId, { force: true, deps, complet: true });
  if ("skipped" in p) return { ...RIEN, skipped: p.skipped, complete: true };
  // Hors d'un bureau (personne, fiche « à classer ») : jamais la recherche complète (ni registre par le nom, ni « Le bureau »,
  // ni sa réserve) : la recherche LÉGÈRE des coordonnées professionnelles, avec les règles des personnes. Tenu ici, par le code.
  if (p.f.nature !== "bureau") {
    const r = await chercherCoordonnees(admin, architectId, { force: true, declencheePar: "bouton", deps });
    return { ...r, pasUnBureau: true };
  }
  const bureau = true;

  // 1. Sans IA, s'il manque une coordonnée (une erreur imprévue : comme si rien n'était trouvé).
  let sansIA: ResultatSansIA | null = null;
  if (p.manque.length > 0) {
    try {
      sansIA = await chercherSansIA(p, { lire: deps.lirePageAvecAdresse ?? (deps.lirePage ? async (u) => ({ html: await deps.lirePage!(u), url: u }) : deps.demanderComplet ? async () => Promise.reject(new Error("aucune page réelle dans un essai")) : lirePageAvecAdresseParDefaut), attendre: deps.attendre });
    } catch {
      sansIA = null;
    }
  }
  const vSansIA: Verification = sansIA ? verificationSansIA(p, sansIA) : { email: null, phone: null, website: null, siteVerifie: null, motifs: [], refusees: [] };
  const restant = p.manque.filter((m) => (m === "email" ? !vSansIA.email : !vSansIA.phone));

  // 2. Le registre ouvert, lu par le code (gratuit).
  const { data: source } = await admin.from("architects").select("source_nom, source_id").eq("id", architectId).maybeSingle();
  const lecture: LectureRegistre = await (deps.registre ?? lireLeRegistre)({ name: p.f.name, canton: p.f.canton, address: p.f.address, source_nom: source?.source_nom ?? null, source_id: source?.source_id ?? null })
    .then((x): LectureRegistre => (x && typeof x === "object" && "etat" in x && "officiel" in x ? (x as LectureRegistre) : { officiel: (x as Dossier["registre"]["officiel"]) ?? null, etat: x ? "lu" : "absent" }))
    .catch((): LectureRegistre => ({ officiel: null, etat: "muet" }));
  const lu = lecture.officiel;
  // La Feuille officielle suisse du commerce, par le n° IDE (gratuite) : capital, inscription, et les publications nettoyées
  // pour la consigne. Dans un essai (registre ou service remplacés), seulement si elle est remplacée aussi : aucune lecture réelle.
  const lireFosc = deps.feuilleOfficielle ?? (deps.registre || deps.demanderComplet ? async () => null : (ide: string) => lireLaFosc(ide));
  const fosc = lu?.ide ? await lireFosc(lu.ide).catch((): LectureFosc => ({ etat: "muette", capital: null, inscription: null, radiation: null, faillite: null, publications: [] })) : null;
  const feuille: FeuilleDuDossier | null =
    fosc?.etat === "lue" ? { capital: fosc.capital, inscription: fosc.inscription, radiation: fosc.radiation, faillite: fosc.faillite } : null;
  const officiel: Dossier["registre"]["officiel"] = lu ? { ...lu, feuille } : null;
  // Les personnes du registre : lues par le CODE dans les publications (personnes-registre.ts), jamais par l'IA.
  const lues = fosc?.etat === "lue" ? personnesDeLaFeuille(fosc.publications) : { personnes: [], citees: 0 };
  const essaye: EssaisDuRegistre = {
    registre: lu ? "lu" : lecture.etat === "lu" ? "absent" : lecture.etat,
    feuille: fosc ? fosc.etat : "pas_lue",
    publications: fosc?.publications.length ?? 0,
  };

  const essais: Essais = {
    sitesEssayes: sansIA?.essayes ?? [],
    site: sansIA?.site ?? null,
    pagesLues: sansIA?.pagesLues.length ?? 0,
    ...(sansIA?.siteAVerifier ? { siteAVerifier: sansIA.siteAVerifier } : {}),
    ...(sansIA?.sansEssai ? { sansEssai: sansIA.sansEssai } : {}),
  };
  // Ce que la lecture gratuite a fait, en une ligne durable pour la carte (« Site lu sans IA le … : … »).
  const trouvesSansIA = [vSansIA.email ? "e-mail" : null, vSansIA.phone ? "téléphone" : null].filter(Boolean);
  const lectureGratuite =
    p.manque.length === 0
      ? null
      : [phraseDesEssais(essais) || (p.f.website ? `Site déjà connu : ${domaineDe(p.f.website)}.` : "Aucun site essayé."), trouvesSansIA.length ? `Trouvé : ${trouvesSansIA.join(" et ")}.` : "Rien de vérifié sur le site."].join(" ").slice(0, 300);

  // Ce que le code a lu, pour les règles du dossier (appliquerLesRegles), gratuit ou complet.
  const entreeDuCode: EntreeDuDossier = { officiel, personnes: lues.personnes, personnesCitees: lues.citees, essaye, lectureGratuite, vaudois: p.f.canton === "VD" };
  const contexte: ContexteDesRegles = { nomDuBureau: p.f.name, nomsConnus: (fosc?.publications ?? []).flatMap((x) => nomsDansLeTexte(x.texte)) };

  /** Le dossier gratuit (le registre lu par le code, la lecture du site), gardé quand l'IA ne part pas ou échoue. */
  const garderDossierGratuit = async (rechercheId: string | null) => {
    const gratuit = appliquerLesRegles({ ...entreeDuCode, complet: false }, contexte);
    // Le même dossier gratuit que le dernier : rien de nouveau n'est écrit (cinq appuis refusés n'empilent pas cinq dossiers).
    const { data: dernier } = await admin
      .from("architectes_dossiers")
      .select("id, rapport")
      .eq("architect_id", architectId)
      .is("recherche_id", null)
      .order("cherche_le", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (dernier && JSON.stringify(dossierLu(dernier.rapport, contexte)) === JSON.stringify(dossierLu(gratuit, contexte))) {
      // Rien de nouveau : le contenu n'est pas réécrit, seule sa date suit (la carte dit « Site lu sans IA le » d'aujourd'hui).
      await admin.from("architectes_dossiers").update({ cherche_le: new Date().toISOString() }).eq("id", dernier.id);
      return;
    }
    await garderDossier(admin, architectId, rechercheId, 0, gratuit);
  };

  // Sans IA possible : l'étape gratuite est écrite avec sa ligne « sans_ia » (sans marquer la fiche « cherchée » s'il manque
  // encore quelque chose), et le dossier gratuit est gardé.
  const ecrireSansIA = async (raison: string, refus?: { refus: RaisonRefus; resteUsd?: number }): Promise<ResultatComplet> => {
    const fait = p.manque.length
      ? await enregistrerSansIA(admin, p, vSansIA, essais, deps, { iaPasPartie: raison }, { marquerCherchee: restant.length === 0 })
      : { ...RIEN, iaPasPartie: raison };
    await garderDossierGratuit(null);
    return { ...fait, iaPasPartie: raison, essais, complete: true, registreLu: essaye.registre === "lu", ...(refus ?? {}) };
  };
  if (!deps.demanderComplet && !process.env.ANTHROPIC_API_KEY) return ecrireSansIA(IA_PAS_BRANCHEE);

  // 3. La réservation de la recherche complète (ligne « complete »).
  const coutReserve = Math.round(coutAuPireComplet() * 1e6) / 1e6;
  const demande = restant.length ? [...restant, ...(p.f.website || sansIA?.site ? [] : ["site" as const])] : (["email", "telephone"] as const);
  const { data: reservee, error: erreurReserve } = await admin.rpc("coordonnees_reserver", { p_fiche: architectId, p_cout_au_pire: coutReserve, p_declenchee_par: "complete", p_modele: MODELE, p_demande: [...demande] });
  if (erreurReserve) throw new Error("La réservation sur le plafond a échoué : aucune recherche n'est partie.");
  const r = (reservee ?? {}) as { accorde?: boolean; raison?: RaisonRefus; message?: string; recherche_id?: string; reste_usd?: number | string; budget_usd?: number | string };
  const resteUsd = Number(r.reste_usd ?? NaN);
  if (!r.accorde || !r.recherche_id) {
    const refus = { refus: r.raison ?? ("plafond_atteint" as RaisonRefus), ...(Number.isFinite(resteUsd) ? { resteUsd } : {}) };
    if (r.raison === "plafond_a_zero" || r.raison === "plafond_atteint") {
      return ecrireSansIA(`L'IA n'est pas partie : ${phrasePlafondComplet({ resteUsd: Number.isFinite(resteUsd) ? resteUsd : 0, plafondUsd: Number(r.budget_usd ?? 0), reserveUsd: coutReserve })}`, refus);
    }
    return { ...RIEN, skipped: r.message || "La recherche n'a pas été accordée.", ...refus, complete: true };
  }
  const rechercheId = r.recherche_id;

  let solde: Solde | null = null;
  let consomme: Consommation | null = null;
  const ecrit: Ecrit = { site: false, email: false, telephone: false };
  let resultat: ResultatComplet | null = null;
  let echec: unknown = null;
  try {
    const signal = AbortSignal.timeout(DELAI_SERVICE_MS);
    const reponse = await (deps.demanderComplet ?? ((c, s, sig) => demanderAvecPortee(c, s, PORTEE_COMPLETE, sig)))(consigneComplete(p, restant, officiel, sansIA), CONSIGNE_COMPLETE, signal);
    consomme = reponse.consomme;
    const valide = validerDossier(reponse.rapport, { bureau, nomDuBureau: p.f.name, nomsConnus: contexte.nomsConnus });
    if ("erreur" in valide) throw new RechercheEchouee(`Rapport refusé : ${valide.erreur}.`, consomme);
    // 5. Les coordonnées : la vérification de toujours, pour ce qui manque encore (et le site, si la fiche n'en a pas).
    const pIA: FichePrete = { ...p, manque: restant };
    const vIA = restant.length > 0 || !p.f.website ? await verifierLeRapport(pIA, valide.coordonnees, deps.lirePage, { siteDejaVerifie: sansIA?.site ?? null }) : null;
    const v = vIA ? fusionner(vSansIA, vIA) : vSansIA;
    await ecrireSurLaFiche(admin, architectId, v, ecrit, { marquerCherchee: true });
    const propositions = await enregistrerPropositions(admin, architectId, rechercheId, v.refusees);
    // 6. Le dossier : ce que le code a lu, et l'activité de l'IA sous ses formes, par les mêmes règles qu'à la relecture.
    const dossier = appliquerLesRegles({ ...entreeDuCode, ...valide.entree, complet: true }, contexte);
    const cout = coutDe(consomme);
    // Les pages des coordonnées écrites (vérifiées) et proposées ; jamais celle d'une coordonnée refusée sans proposition.
    const pagesDesCoordonnees = [ecrit.email ? v.email?.url : null, ecrit.telephone ? v.phone?.url : null, ...v.refusees.map((x) => x.url)].filter((x): x is string => Boolean(x) && sourceSure(x) !== null);
    const garde = await garderDossier(admin, architectId, rechercheId, cout, dossier, pagesDesCoordonnees);
    const e = garde ? null : { code: "ecriture" };
    const res = resultatDe(p.manque, ecrit.email, ecrit.telephone);
    solde = { resultat: p.manque.length === 0 ? "trouve" : res, consomme, email: ecrit.email, telephone: ecrit.telephone, site: ecrit.site, motifs: [...v.motifs] };
    const filled = ecrit.email ? await completerLesLettres(admin, architectId) : 0;
    resultat = {
      ...RIEN,
      found: ecrit.email,
      foundPhone: ecrit.telephone,
      email: ecrit.email ? v.email!.valeur : null,
      phone: ecrit.telephone ? v.phone!.valeur : null,
      resultat: solde.resultat,
      searches: consomme.recherchesWeb,
      filled,
      coutUsd: cout,
      model: consomme.modele,
      sources: sourcesEcrites(v, ecrit),
      essais: { sitesEssayes: sansIA?.essayes ?? [], site: sansIA?.site ?? null, pagesLues: sansIA?.pagesLues.length ?? 0, ia: { recherches: consomme.recherchesWeb, pages: consomme.pagesLues ?? 0 } },
      propositions,
      complete: true,
      dossierGarde: !e && !dossierVide(dossier),
    };
  } catch (err) {
    echec = err;
    const c = err instanceof RechercheEchouee ? err.consomme : (consomme ?? { ...consommationVide(), appelsSansUsage: err instanceof SearchUnavailableError ? 0 : 1 });
    solde = { resultat: "echec", consomme: c, erreur: (err as Error)?.message || "Erreur inconnue.", email: ecrit.email, telephone: ecrit.telephone, site: ecrit.site, motifs: [code("service", "echec")] };
  } finally {
    const s = solde ?? { resultat: "echec" as const, consomme: { ...consommationVide(), appelsSansUsage: 1 }, erreur: "Recherche interrompue." };
    const cout = await solder(admin, rechercheId, coutReserve, s, deps.attendre ?? attendreParDefaut);
    if (echec) {
      // L'IA a échoué : l'étape gratuite est écrite quand même, avec sa ligne « sans_ia », sans marquer la fiche « cherchée » ;
      // le registre lu par le code n'est pas jeté (dossier gratuit).
      if (!ecrit.email && !ecrit.telephone && !ecrit.site && p.manque.length) {
        await enregistrerSansIA(admin, p, vSansIA, essais, deps, { iaPasPartie: "L'IA a échoué." }, { marquerCherchee: false }).catch(() => undefined);
      }
      await garderDossierGratuit(null).catch(() => undefined);
      if (echec instanceof SearchUnavailableError) throw echec;
      throw new EchecPaye((echec as Error)?.message || "Erreur inconnue.", cout, echec);
    }
  }
  return resultat!;
}

/**
 * Un dossier relu de la base (architectes_dossiers.rapport) : repassé par les MÊMES règles qu'à l'écriture (appliquerLesRegles).
 * Version 2 : tel quel. Version 1 (avant la sixième relecture) : seul ce que le code avait lu est repris (registre ouvert,
 * Feuille officielle, essais, lecture gratuite), avec les spécialités et réalisations ; le registre rendu par l'IA, ses
 * personnes, sa taille en texte, sa note et ses lignes « Pas trouvé » en phrases sont ignorés. Mal formé : null.
 */
export function dossierLu(json: unknown, ctx: ContexteDesRegles = {}): Dossier | null {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return null;
  const d = json as Record<string, unknown>;
  const reg = objet(d.registre);
  const bur = objet(d.bureau);
  const realisations = (annee: (v: unknown) => unknown) =>
    tableau(bur.realisations).map((r) => {
      const q = objet(r);
      return { titre: q.titre, lieu: q.lieu ?? "", annee: annee(q.annee), source_url: q.source };
    });
  if (d.version === 2) {
    const taille = objet(bur.taille);
    return appliquerLesRegles(
      {
        officiel: reg.officiel,
        personnes: reg.personnes,
        personnesCitees: reg.personnesCitees,
        bureau: { taille_min: taille.min ?? null, taille_max: taille.max ?? null, specialites: bur.specialites, source_url: bur.source, realisations: realisations((a) => a) },
        non_trouve: d.nonTrouve,
        complet: d.complet,
        lectureGratuite: d.lectureGratuite,
        essaye: d.essaye,
        lignesEcartees: d.lignesEcartees,
        vaudois: d.vaudois,
      },
      ctx,
    );
  }
  if (d.version === 1) {
    return appliquerLesRegles(
      {
        officiel: reg.officiel,
        bureau: {
          taille_min: null,
          taille_max: null,
          specialites: bur.specialites,
          source_url: bur.source,
          realisations: realisations((a) => (typeof a === "string" && /^\d{4}$/.test(a.trim()) ? Number(a.trim()) : null)),
        },
        complet: d.complet !== false,
        lectureGratuite: d.lectureGratuite,
        essaye: d.essaye,
        lignesEcartees: d.lignesEcartees,
      },
      ctx,
    );
  }
  return null;
}

const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/;
const dateIso = (v: unknown): string | null => (typeof v === "string" && DATE_ISO.test(v) ? v : null);

/** La Feuille officielle d'un dossier relu : chaque information avec une date et une adresse sûres, sinon retirée. */
function feuilleLue(v: unknown): FeuilleDuDossier | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const f = v as Record<string, unknown>;
  const ref = (x: unknown) => {
    const o = x && typeof x === "object" ? (x as Record<string, unknown>) : null;
    const date = dateIso(o?.date);
    const url = sourceSure(o?.url);
    return o && date && url ? { o, date, url } : null;
  };
  const c = ref(f.capital);
  const valeur = c ? libre(c.o.valeur, 40) : null;
  const i = ref(f.inscription);
  const r = ref(f.radiation);
  const fa = ref(f.faillite);
  return {
    capital: c && valeur ? { valeur, date: c.date, url: c.url } : null,
    inscription: i ? { date: i.date, journal: dateIso(i.o.journal) ?? i.date, url: i.url } : null,
    radiation: r ? { date: r.date, url: r.url } : null,
    faillite: fa ? { date: fa.date, url: fa.url, etat: (["prononcee", "revoquee", "suspendue", "cloturee", "a_lire"] as const).find((x) => x === fa.o.etat) ?? "a_lire" } : null,
  };
}

/** Ce qui a été essayé au registre, relu : des valeurs connues seulement. */
function essaisLus(v: unknown): EssaisDuRegistre | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const e = v as Record<string, unknown>;
  const registre = (["lu", "absent", "plusieurs", "muet", "sans_localite", "sans_canton"] as const).find((x) => x === e.registre) ?? null;
  const feuille = e.feuille === "lue" || e.feuille === "aucune" || e.feuille === "muette" || e.feuille === "pas_lue" ? e.feuille : null;
  if (!registre || !feuille) return null;
  const n = Number(e.publications);
  return { registre, feuille, publications: Number.isInteger(n) && n >= 0 && n <= 20 ? n : 0 };
}

/** Le dossier a-t-il quelque chose à montrer ? */
export function dossierVide(d: Dossier): boolean {
  return !d.registre.officiel && d.registre.personnes.length === 0 && !d.bureau.taille && d.bureau.specialites.length === 0 && d.bureau.realisations.length === 0;
}

/** La taille écrite par le code : « environ 8 personnes », « 5 à 10 personnes ». */
export function phraseTaille(t: Dossier["bureau"]["taille"]): string | null {
  if (!t) return null;
  if (t.min === t.max) return `environ ${t.min} ${t.min > 1 ? "personnes" : "personne"}`;
  return `${t.min} à ${t.max} personnes`;
}

/** Une recherche complète plus récente que cela : « Mettre à jour » demande une confirmation avant de relancer l'IA. */
export const DELAI_CONFIRMATION_MS = 7 * 86_400_000;

/** La dernière recherche complète date-t-elle de moins de sept jours ? */
export function rechercheCompleteRecente(le: string | null | undefined, maintenant = Date.now()): boolean {
  const t = le ? new Date(le).getTime() : NaN;
  return Number.isFinite(t) && maintenant - t < DELAI_CONFIRMATION_MS;
}
