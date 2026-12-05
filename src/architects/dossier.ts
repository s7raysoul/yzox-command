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
import { chercherSansIA, type ResultatSansIA } from "./adresse-evidente";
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
import { morceauxDeFonction, nomDePersonne, nomsDansLeTexte } from "./personnes-registre";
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
// Coût au pire (Sonnet 5.5), voir coutAuPireComplet : 2,48 $ : (658 000 × 2 $ + 16 000 × 10 $) + 2 × (162 000 × 2 $ + 16 000 × 10 $),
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
const typeSource = { anyOf: [{ type: "string", enum: ["site_du_bureau", "annuaire_professionnel", "autre"] }, { type: "null" }] };
const confiance = { type: "string", enum: ["haute", "moyenne", "faible"] };

/**
 * Le rapport strict de la recherche complète (le modèle l'appelle une fois, à la fin). Le service refuse un schéma strict qui a
 * plus de 16 champs « ou null » (essai payant du 4.12.2026 : 18 champs, erreur 400 avant tout calcul) : les champs secondaires
 * (parts, signature, taille, lieu, année) sont donc des textes, vides quand l'information manque ; la validation rend null pour
 * un texte vide (court). Un essai compte ces champs (dossier.test.ts).
 */
export const OUTIL_DOSSIER = {
  name: "report_bureau",
  description: "Rapporte tout ce qui a été trouvé sur le bureau ou la personne. À appeler une seule fois, à la fin, même quand presque rien n'a été trouvé.",
  strict: true,
  input_schema: {
    type: "object" as const,
    additionalProperties: false,
    required: ["coordonnees", "registre", "bureau", "non_trouve", "note"],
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
      registre: {
        type: "object",
        additionalProperties: false,
        required: ["forme", "capital", "date_inscription", "siege", "source_url", "personnes"],
        properties: {
          forme: { ...texteOuNull, description: "Forme juridique (Sàrl, SA, raison individuelle…)." },
          capital: { ...texteOuNull, description: "Capital social tel qu'écrit (« CHF 20'000 »), sinon null." },
          date_inscription: { ...texteOuNull, description: "Date d'inscription au registre du commerce, sinon null." },
          siege: { ...texteOuNull, description: "Commune du siège." },
          source_url: { ...texteOuNull, description: "Page où ces informations du registre ont été lues." },
          personnes: {
            type: "array",
            description: "Personnes inscrites au registre du commerce pour cette entreprise : nom et fonction seulement. JAMAIS le domicile ni la commune d'origine.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["nom", "fonction", "parts", "signature", "source_url"],
              properties: {
                nom: { type: "string", description: "Prénom et nom, sans domicile ni lieu d'origine." },
                fonction: { type: "string", description: "Associé, associé gérant, gérant, administrateur, président…" },
                parts: { type: "string", description: "Parts sociales publiées (« 10 parts de CHF 1'000 »), sinon une chaîne vide." },
                signature: { type: "string", description: "Signature individuelle, collective à deux…, sinon une chaîne vide." },
                source_url: { type: "string" },
              },
            },
          },
        },
      },
      bureau: {
        type: "object",
        additionalProperties: false,
        required: ["taille", "specialites", "source_url", "realisations"],
        properties: {
          taille: { type: "string", description: "Taille du bureau (nombre de collaborateurs) si elle est publiée, sinon une chaîne vide." },
          specialites: { type: "array", items: { type: "string" } },
          source_url: texteOuNull,
          realisations: {
            type: "array",
            description: "Quelques réalisations ou projets récents en Suisse romande.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["titre", "lieu", "annee", "source_url"],
              properties: { titre: { type: "string" }, lieu: { type: "string", description: "Lieu, sinon une chaîne vide." }, annee: { type: "string", description: "Année, sinon une chaîne vide." }, source_url: { type: "string" } },
            },
          },
        },
      },
      non_trouve: { type: "array", items: { type: "string" }, description: "Ce qui n'a pas été trouvé (phrases courtes)." },
      note: { type: "string", description: "Une phrase : où les informations ont été trouvées." },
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

/** Les sujets d'une ligne « Pas trouvé » (« Sujet : phrase »), dans l'ordre d'affichage. */
export const SUJETS_NON_TROUVE = ["E-mail", "Téléphone", "Site", "Registre du commerce", "Associés et parts", "Taille", "Spécialités", "Réalisations"] as const;
/** Une ligne « Pas trouvé » : 140 caractères au plus. */
export const NON_TROUVE_MAX = 140;

export const CONSIGNE_COMPLETE = `Tu fais la recherche complète sur un bureau d'architecture en Suisse : ses coordonnées professionnelles, ce que publie le registre du commerce, et ce que le bureau montre de lui-même. Une entreprise de construction souhaite le connaître avant de le contacter au sujet d'un projet.

Tes moyens : 4 recherches web (web_search) et 4 pages ouvertes (web_fetch) au plus. Utilise-les : une recherche complète qui rend un rapport sans avoir rien ouvert est un échec.

Étapes OBLIGATOIRES, dans cet ordre, quoi que l'application ait déjà trouvé :
1. Coordonnées : s'il manque le site, l'e-mail ou le téléphone, trouve le site officiel du bureau et ouvre sa page contact (ou impressum). Si la consigne dit « Les coordonnées sont déjà connues », saute seulement cette étape-ci.
2. Registre du commerce, TOUJOURS : lis la publication officielle du registre et note le capital, la date d'inscription, les personnes inscrites avec leur fonction, leurs parts et leur mode de signature. Si la consigne donne « Feuille officielle suisse du commerce (lue par l'application) », c'est la source officielle : prends-y ces informations, avec l'adresse de la publication comme source, sans rouvrir la page. Sinon, cherche la publication sur la Feuille officielle suisse du commerce (shab.ch, amtsblattportal.ch) et ouvre-la ; n'ouvre aucune autre page du registre (les extraits cantonaux et Zefix sont des pages vides pour toi). N'utilise ni moneyhouse, ni help.ch, ni northdata, ni easymonitoring, ni business-monitor, ni prestations.vd.ch (leurs conditions l'interdisent).
3. Le bureau, TOUJOURS : ouvre son site (pages bureau, « à propos », équipe, projets ou réalisations) et note sa taille si elle est écrite, ses spécialités, et 3 à 5 réalisations ou projets (titre, lieu, année), chacun avec sa page.
4. Seulement ensuite : le rapport (report_bureau).
Ne rends jamais le rapport sans avoir fait les étapes 2 et 3. Si l'une n'a rien donné, dis-le dans « non_trouve ».

« non_trouve » : une ligne courte par sujet, au format « Sujet : phrase », le sujet parmi ${SUJETS_NON_TROUVE.join(", ")} ; une phrase simple, à la troisième personne, 140 caractères au plus ; dis soit que l'information n'est pas publiée, soit quelle page n'a pas pu être ouverte, sans mélanger. Exemples : « Réalisations : pas de page projets sur le site du bureau » ; « Registre du commerce : aucune publication à la Feuille officielle depuis 2018 » ; « Téléphone : la page contact n'a pas pu être ouverte ».

Règles :
${REGLES_DES_COORDONNEES}
- Pour les coordonnées, après le site du bureau seulement : les annuaires professionnels (SIA, REG, associations cantonales d'architectes) et les pages publiques professionnelles.
- Les coordonnées vont dans « coordonnees », avec ces règles ; une coordonnée déjà connue est rapportée à null.
- Registre : n'écris JAMAIS le domicile, la commune d'origine, la nationalité ni la date de naissance d'une personne, même s'ils figurent sur la page (« Dupont Jean, de Bulle, à Pully » s'écrit « Dupont Jean »). Seulement les personnes encore inscrites (pas celles dont la signature est radiée).
- Pour une personne (pas un bureau) : seulement son activité professionnelle (son bureau, ses coordonnées professionnelles) ; « registre.personnes » reste vide ; rien sur sa vie privée.
- Chaque information a l'adresse de la page où tu l'as lue ; ne devine jamais.
- Termine toujours par un appel à report_bureau.`;

// ——— Le dossier validé ———

export type PersonneDuRegistre = { nom: string; fonction: string; parts: string | null; signature: string | null; source: string };
export type Realisation = { titre: string; lieu: string | null; annee: string | null; source: string };

/** Le dossier gardé (architectes_dossiers.rapport) : seulement des valeurs validées, chacune avec sa source. */
export type Dossier = {
  version: 1;
  registre: {
    /**
     * Lu par le code dans le registre ouvert (LINDAS), gratuitement ; capital et inscription lus par le code dans la Feuille
     * officielle suisse du commerce (fosc.ts), avec l'adresse de la dernière publication.
     */
    officiel: {
      ide: string | null;
      raison: string | null;
      forme: string | null;
      adresse: string | null;
      but: string | null;
      source: string | null;
      /** Lu par le code dans la Feuille officielle : chaque information avec SA publication. */
      feuille?: FeuilleDuDossier | null;
    } | null;
    /** Rendu par l'IA, avec sa page. */
    forme: string | null;
    capital: string | null;
    dateInscription: string | null;
    siege: string | null;
    source: string | null;
    personnes: PersonneDuRegistre[];
  };
  bureau: { taille: string | null; specialites: string[]; source: string | null; realisations: Realisation[] };
  nonTrouve: string[];
  note: string | null;
  /** La recherche complète par l'IA a eu lieu (false : seulement le registre lu par le code et la lecture gratuite). */
  complet?: boolean;
  /** Ce que la lecture gratuite du site a fait (une ligne), ou null. */
  lectureGratuite?: string | null;
  /** Ce que l'application a essayé au registre (la carte le dit). */
  essaye?: EssaisDuRegistre | null;
  /** Les lignes de texte libre écartées parce qu'elles parlaient d'une personne (seulement leur nombre). */
  lignesEcartees?: number;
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

export const LIMITES = { personnes: 15, realisations: 8, specialites: 8, nonTrouve: 10 };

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

/** Un texte libre du dossier (spécialité, réalisation, taille, « pas trouvé », note) : écarté s'il est privé. */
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
const libre = (v: unknown, max: number, juge: Juge = { noms: [], ecartees: 0 }, options: { anneeApresUnNom?: boolean | "suivie-d-une-virgule" } = {}): string | null => {
  if (typeof v !== "string") return null;
  const entier = v.replace(CONTROLE, " ").replace(/\s+/g, " ").trim();
  if (!entier) return null;
  if (marqueDePersonne(entier, juge.noms, options)) {
    juge.ecartees++;
    return null;
  }
  return entier.slice(0, max);
};

/** Le rapport de l'IA, validé strictement : les coordonnées (au format de la recherche légère) et le dossier ; ou le défaut. */
export function validerDossier(
  x: unknown,
  { bureau, nomDuBureau = null, nomsConnus = [] }: { bureau: boolean; nomDuBureau?: string | null; nomsConnus?: readonly string[] },
): { coordonnees: Rapport; dossier: Omit<Dossier, "registre"> & { registre: Omit<Dossier["registre"], "officiel"> } } | { erreur: string } {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return { erreur: "le rapport n'est pas un objet" };
  const o = x as Record<string, unknown>;
  const c = (o.coordonnees ?? {}) as Record<string, unknown>;
  const reg = (o.registre ?? {}) as Record<string, unknown>;
  const bur = (o.bureau ?? {}) as Record<string, unknown>;
  if (typeof c !== "object" || typeof reg !== "object" || typeof bur !== "object") return { erreur: "rapport mal formé" };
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
    // La note de l'IA est jugée comme un texte libre (avec les noms connus plus bas) : marquée, elle est vide.
    note: "",
  };
  const liste = (v: unknown) => (Array.isArray(v) ? v : []);
  // Les personnes du registre : un bureau seulement ; nom sans lieux, jamais un texte qui dit un domicile ou une origine.
  const personnes: PersonneDuRegistre[] = bureau
    ? liste(reg.personnes)
        .map((p) => personneSure((p ?? {}) as Record<string, unknown>, sourceSure, "source_url"))
        .filter((p): p is PersonneDuRegistre => p !== null)
        .slice(0, LIMITES.personnes)
    : [];
  const juge: Juge = { noms: nomsASurveiller([...personnes.map((p) => p.nom), ...nomsConnus], nomDuBureau), ecartees: 0 };
  const note = libre(o.note, 300, juge);
  coordonnees.note = note ?? "";
  const realisations: Realisation[] = liste(bur.realisations)
    .map((r) => {
      const q = (r ?? {}) as Record<string, unknown>;
      // Un titre de réalisation peut finir par son année entre parenthèses (« Villa Exemplo (2019) ») : pas une marque ici.
      const titre = libre(q.titre, 200, juge, { anneeApresUnNom: "suivie-d-une-virgule" });
      const source = sourceSure(q.source_url);
      // Une réalisation dont un champ est privé : écartée.
      if (textePrive(court(q.lieu, 80)) || textePrive(court(q.annee, 20)) || (typeof q.lieu === "string" && marqueDePersonne(q.lieu, juge.noms))) return null;
      return titre && source ? { titre, lieu: court(q.lieu, 80), annee: court(q.annee, 20), source } : null;
    })
    .filter((r): r is Realisation => r !== null)
    .slice(0, LIMITES.realisations);
  const specialites = liste(bur.specialites)
    .map((s) => libre(s, 80, juge))
    .filter((s): s is string => Boolean(s))
    .slice(0, LIMITES.specialites);
  const nonTrouve = lignesNonTrouve(liste(o.non_trouve), juge);
  const sourceRegistre = sourceSure(reg.source_url);
  const sourceBureau = sourceSure(bur.source_url);
  const taille = sourceBureau ? libre(bur.taille, 80, juge) : null;
  return {
    coordonnees,
    dossier: {
      version: 1,
      registre: {
        // Une information du registre sans page sûre n'est pas gardée.
        forme: sourceRegistre ? court(reg.forme, 80) : null,
        capital: sourceRegistre ? court(reg.capital, 80) : null,
        dateInscription: sourceRegistre ? court(reg.date_inscription, 40) : null,
        siege: sourceRegistre ? court(reg.siege, 80) : null,
        source: sourceRegistre,
        personnes,
      },
      bureau: {
        taille: sourceBureau ? taille : null,
        specialites: sourceBureau ? specialites : [],
        source: sourceBureau,
        realisations,
      },
      nonTrouve,
      note,
      lignesEcartees: juge.ecartees,
    },
  };
}

/** Toutes les pages sources d'un dossier (pour la colonne sources), sans doublon. */
export function sourcesDuDossier(d: Dossier, coordonnees?: Rapport): string[] {
  const s = [
    d.registre.officiel?.source,
    d.registre.officiel?.feuille?.capital?.url,
    d.registre.officiel?.feuille?.inscription?.url,
    d.registre.officiel?.feuille?.radiation?.url,
    d.registre.officiel?.feuille?.faillite?.url,
    d.registre.source,
    ...d.registre.personnes.map((p) => p.source),
    d.bureau.source,
    ...d.bureau.realisations.map((r) => r.source),
    coordonnees?.email_source_url,
    coordonnees?.telephone_source_url,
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
    const localiteFiche = searchKey(localityOf(f.address ?? null) ?? "");
    if (!uid) {
      if (!f.canton || !/^[A-Z]{2}$/.test(f.canton)) return { officiel: null, etat: "sans_canton" };
      if (!localiteFiche) return { officiel: null, etat: "sans_localite" };
      const r = await chercherAuRegistre(f.name, { canton: f.canton as never }, deps);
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

/**
 * Les lignes « Pas trouvé », validées : « Sujet : phrase » (sujet reconnu, écrit comme dans SUJETS_NON_TROUVE), une ligne par
 * sujet, 140 caractères au plus (coupée au dernier mot), rien de privé. Une ligne sans sujet reconnu reste, coupée de même.
 */
export function lignesNonTrouve(brutes: unknown[], juge: Juge = { noms: [], ecartees: 0 }): string[] {
  const vus = new Set<string>();
  const lignes: string[] = [];
  for (const b of brutes) {
    // Une phrase fixe écrite par le code (associés et parts) : gardée telle quelle.
    if (typeof b === "string" && (PHRASES_ASSOCIES as readonly string[]).includes(b)) {
      if (!vus.has("associes et parts")) {
        vus.add("associes et parts");
        lignes.push(b);
      }
      continue;
    }
    // Un sujet qui porte sur des personnes (associés, gérants, administrateurs, signature…) : le texte de l'IA n'est jamais
    // gardé (le code écrit sa propre phrase, phraseAssocies) ; jugé avant, pour être compté s'il était marqué.
    if (typeof b === "string" && SUJET_DE_PERSONNES.test(b.split(":")[0] ?? "") && b.includes(":")) {
      juge.ecartees += marqueDePersonne(b, juge.noms) ? 1 : 0;
      continue;
    }
    const t = libre(b, 400, juge);
    if (!t) continue;
    const m = /^([^:]{2,30}?)\s*:\s*(.+)$/.exec(t);
    const sujet = m ? SUJETS_NON_TROUVE.find((x) => searchKey(x) === searchKey(m[1])) : undefined;
    const cle = sujet ?? searchKey(t);
    if (vus.has(cle)) continue;
    vus.add(cle);
    let ligne = sujet ? `${sujet} : ${m![2]}` : t;
    if (ligne.length > NON_TROUVE_MAX) ligne = `${ligne.slice(0, NON_TROUVE_MAX - 1).replace(/\s+\S*$/, "")}…`;
    lignes.push(ligne);
    if (lignes.length >= LIMITES.nonTrouve) break;
  }
  return lignes;
}

/** Le sujet d'une ligne « Pas trouvé » qui porte sur des personnes. */
const SUJET_DE_PERSONNES = /associ|g[ée]rant|administrat|signature|personne|dirigeant|gesellschaft|gesch[äa]ftsf|verwaltungsrat|inhaber|soci[oa]|amministrat/i;

/** Les phrases fixes du sujet « Associés et parts », selon ce que l'application a lu à la Feuille officielle. */
export const PHRASES_ASSOCIES = [
  "Associés et parts : pas trouvés dans les publications lues.",
  "Associés et parts : aucune publication à la Feuille officielle depuis 2018.",
  "Associés et parts : la Feuille officielle n'a pas répondu.",
  "Associés et parts : pas de n° IDE connu, aucune publication lue.",
] as const;

/** La phrase fixe « Associés et parts » pour cet état de la Feuille officielle. */
export function phraseAssocies(feuille: EssaisDuRegistre["feuille"]): string {
  return feuille === "lue" ? PHRASES_ASSOCIES[0] : feuille === "aucune" ? PHRASES_ASSOCIES[1] : feuille === "muette" ? PHRASES_ASSOCIES[2] : PHRASES_ASSOCIES[3];
}

/** Le dossier gratuit : le registre lu par le code et la lecture du site, sans rien de l'IA. */
export function dossierSansIA(officiel: Dossier["registre"]["officiel"], lectureGratuite: string | null, essaye: EssaisDuRegistre | null = null): Dossier {
  return {
    version: 1,
    registre: { officiel, forme: null, capital: null, dateInscription: null, siege: null, source: null, personnes: [] },
    bureau: { taille: null, specialites: [], source: null, realisations: [] },
    nonTrouve: [],
    note: null,
    complet: false,
    lectureGratuite,
    essaye,
  };
}

/** Garde un dossier (architectes_dossiers) ; une erreur est journalisée, jamais levée. Rend vrai s'il a été gardé. */
export async function garderDossier(admin: Admin, architectId: string, rechercheId: string | null, coutUsd: number, dossier: Dossier, coordonnees?: Rapport): Promise<boolean> {
  const { error } = await admin.from("architectes_dossiers").insert({
    architect_id: architectId,
    recherche_id: rechercheId,
    cout_usd: Math.min(100, Math.max(0, coutUsd)),
    rapport: dossier as never,
    sources: sourcesDuDossier(dossier, coordonnees),
  });
  if (error) console.error("Recherche complète : le dossier n'a pas pu être gardé", { architectId, code: error.code ?? null });
  return !error;
}

// ——— Le déroulé ———

export type ResultatComplet = ResultatRecherche & { complete: true; dossierGarde?: boolean };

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

/** Ce que la Feuille officielle a donné, pour la consigne (textes déjà sans origine ni domicile). */
function lignesDeLaFosc(fosc: LectureFosc | null, ide: string | null | undefined): string[] {
  if (!fosc || !ide) return [];
  if (fosc.etat === "aucune") return [`Feuille officielle suisse du commerce : l'application n'y a trouvé aucune publication pour l'IDE ${ide} depuis septembre 2018.`];
  if (fosc.etat === "muette") return [`Feuille officielle suisse du commerce : le service n'a pas répondu à l'application ; cherche toi-même la publication pour l'IDE ${ide}.`];
  return [
    "Feuille officielle suisse du commerce (lue par l'application ; origine, domicile et adresses retirés) :",
    fosc.capital ? `- Capital : ${fosc.capital.valeur} (publication du ${fosc.capital.date})` : "",
    fosc.inscription ? `- Inscription au registre : ${fosc.inscription.journal}` : "",
    fosc.radiation ? `- Radiée : publication du ${fosc.radiation.date}` : "",
    fosc.faillite ? `- Faillite (${{ prononcee: "prononcée", revoquee: "révoquée", suspendue: "procédure suspendue faute d'actif", cloturee: "procédure clôturée", a_lire: "publication à lire" }[fosc.faillite.etat]}) : publication du ${fosc.faillite.date}` : "",
    ...fosc.publications.map((x) => `- Publication du ${x.date} (${x.genre}), source ${x.url} : ${x.texte || "(texte retiré : données privées)"}`),
  ].filter(Boolean);
}

/** La consigne de la recherche complète : la fiche, ce qui est déjà connu (registre lu par le code, étape sans IA). */
export function consigneComplete(
  p: FichePrete,
  restant: ("email" | "telephone")[],
  officiel: Dossier["registre"]["officiel"],
  sansIA: ResultatSansIA | null,
  fosc: LectureFosc | null = null,
): string {
  // Ce que l'étape gratuite a déjà trouvé n'est pas redemandé (relecture) : la consigne ne demande que ce qui manque encore.
  const base = consignePour(p.f, restant.length ? restant : ["email", "telephone"], { ...(p.extras ?? {}), ...(sansIA ? { sansIA } : {}) });
  const dejaTrouve =
    restant.length === 0
      ? "Les coordonnées sont déjà connues : saute l'étape 1 et rapporte-les à null dans « coordonnees ». Les étapes 2 (registre) et 3 (le bureau) restent obligatoires."
      : "";
  const connu = [
    p.f.email ? `E-mail déjà connu : ${p.f.email}` : "",
    p.f.phone ? `Téléphone déjà connu : ${p.f.phone}` : "",
    officiel ? `Registre du commerce (déjà lu) : ${[officiel.raison, officiel.forme, officiel.ide ? `IDE ${officiel.ide}` : "", officiel.adresse].filter(Boolean).join(", ")}` : "",
    ...lignesDeLaFosc(fosc, officiel?.ide),
    p.f.canton === "VD" ? "Bureau vaudois : l'extrait cantonal du registre (prestations.vd.ch) n'est jamais ouvert ; n'y va pas." : "",
  ].filter(Boolean);
  return [base, dejaTrouve, ...connu, "Recherche complète demandée : fais les étapes 1 à 4 de tes règles, dans l'ordre (étape 1 seulement s'il manque une coordonnée ; étapes 2 et 3 toujours)."].filter(Boolean).join("\n");
}

/** Le domaine d'une adresse de site, sans « www. ». */
function domaineDe(url: string): string {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Un montant « 2,48 $ ». */
const usd = (n: number) => `${(Math.round(n * 100) / 100).toFixed(2).replace(".", ",")} $`;

/** Une réserve affichée : arrondie au centime SUPÉRIEUR (2,484 $ → 2,49 $), pour que « il reste 2,48 $ » ne semble jamais suffire. */
export function reserveAffichee(n: number): number {
  return Math.ceil(Math.round(n * 1e6) / 1e4) / 100;
}

/**
 * Ce que le plafond permet pour une recherche complète, en une phrase (fiche, avant l'appui ; message après un refus) :
 *   - plafond à 0 : « Le plafond du mois est à 0 $ : la recherche complète par l'IA ne part pas tant qu'il n'est pas réglé. » ;
 *   - reste insuffisant : « Il reste 1,20 $ ce mois sur un plafond de 5,00 $ : la recherche complète demande jusqu'à 2,48 $. »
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

  /** Le dossier gratuit (le registre lu par le code, la lecture du site), gardé quand l'IA ne part pas ou échoue. */
  const garderDossierGratuit = async (rechercheId: string | null) => {
    const gratuit = dossierSansIA(officiel, lectureGratuite, essaye);
    // Le même dossier gratuit que le dernier : rien de nouveau n'est écrit (cinq appuis refusés n'empilent pas cinq dossiers).
    const { data: dernier } = await admin
      .from("architectes_dossiers")
      .select("id, rapport")
      .eq("architect_id", architectId)
      .is("recherche_id", null)
      .order("cherche_le", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (dernier && JSON.stringify(dossierLu(dernier.rapport)) === JSON.stringify(dossierLu(gratuit))) {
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
    return { ...fait, iaPasPartie: raison, essais, complete: true, ...(refus ?? {}) };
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
    const reponse = await (deps.demanderComplet ?? ((c, s, sig) => demanderAvecPortee(c, s, PORTEE_COMPLETE, sig)))(consigneComplete(p, restant, officiel, sansIA, fosc), CONSIGNE_COMPLETE, signal);
    consomme = reponse.consomme;
    const nomsConnus = (fosc?.publications ?? []).flatMap((x) => nomsDansLeTexte(x.texte));
    const valide = validerDossier(reponse.rapport, { bureau, nomDuBureau: p.f.name, nomsConnus });
    if ("erreur" in valide) throw new RechercheEchouee(`Rapport refusé : ${valide.erreur}.`, consomme);
    // 5. Les coordonnées : la vérification de toujours, pour ce qui manque encore (et le site, si la fiche n'en a pas).
    const pIA: FichePrete = { ...p, manque: restant };
    const vIA = restant.length > 0 || !p.f.website ? await verifierLeRapport(pIA, valide.coordonnees, deps.lirePage, { siteDejaVerifie: sansIA?.site ?? null }) : null;
    const v = vIA ? fusionner(vSansIA, vIA) : vSansIA;
    await ecrireSurLaFiche(admin, architectId, v, ecrit, { marquerCherchee: true });
    const propositions = await enregistrerPropositions(admin, architectId, rechercheId, v.refusees);
    // 6. Le dossier.
    // Les associés : jamais le texte de l'IA ; sans personne validée, la phrase fixe du code, selon la Feuille officielle.
    const associes = valide.dossier.registre.personnes.length === 0 ? [phraseAssocies(essaye.feuille)] : [];
    const nonTrouve = [...(p.f.canton === "VD" ? [EXTRAIT_VAUDOIS_PAS_OUVERT] : []), ...associes, ...valide.dossier.nonTrouve].slice(0, LIMITES.nonTrouve);
    const dossier: Dossier = { ...valide.dossier, nonTrouve, registre: { ...valide.dossier.registre, officiel }, complet: true, lectureGratuite, essaye };
    const cout = coutDe(consomme);
    const garde = await garderDossier(admin, architectId, rechercheId, cout, dossier, valide.coordonnees);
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
      note: valide.coordonnees.note,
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
 * Un dossier relu de la base (architectes_dossiers.rapport), revalidé avant l'affichage : seulement les champs attendus, des
 * textes bornés, des sources sûres. Mal formé : null (la carte n'affiche alors que les coordonnées).
 */
export function dossierLu(json: unknown): Dossier | null {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return null;
  const d = json as Record<string, unknown>;
  if (d.version !== 1) return null;
  const reg = (d.registre ?? {}) as Record<string, unknown>;
  const bur = (d.bureau ?? {}) as Record<string, unknown>;
  const liste = (v: unknown) => (Array.isArray(v) ? v : []);
  const off = reg.officiel && typeof reg.officiel === "object" ? (reg.officiel as Record<string, unknown>) : null;
  const personnes = liste(reg.personnes)
    .map((p) => personneSure((p ?? {}) as Record<string, unknown>, sourceSure, "source"))
    .filter((p): p is PersonneDuRegistre => p !== null)
    .slice(0, LIMITES.personnes);
  // Relu de la base, chaque texte libre est rejugé (avec les personnes du dossier) : une ligne marquée n'est pas affichée.
  const juge: Juge = { noms: nomsASurveiller(personnes.map((p) => p.nom), typeof off?.raison === "string" ? off.raison : null), ecartees: 0 };
  return {
    version: 1,
    registre: {
      officiel: off
        ? {
            ide: court(off.ide, 20),
            raison: court(off.raison, 200),
            forme: court(off.forme, 80),
            adresse: court(off.adresse, 300),
            but: court(off.but, 1500),
            source: sourceSure(off.source),
            feuille: feuilleLue(off.feuille),
          }
        : null,
      forme: court(reg.forme, 80),
      capital: court(reg.capital, 80),
      dateInscription: court(reg.dateInscription, 40),
      siege: court(reg.siege, 80),
      source: sourceSure(reg.source),
      personnes,
    },
    bureau: {
      taille: libre(bur.taille, 80, juge),
      specialites: liste(bur.specialites)
        .map((s) => libre(s, 80, juge))
        .filter((s): s is string => Boolean(s))
        .slice(0, LIMITES.specialites),
      source: sourceSure(bur.source),
      realisations: liste(bur.realisations)
        .map((r) => {
          const q = (r ?? {}) as Record<string, unknown>;
          const titre = libre(q.titre, 200, juge, { anneeApresUnNom: "suivie-d-une-virgule" });
          const source = sourceSure(q.source);
          if (textePrive(court(q.lieu, 80)) || textePrive(court(q.annee, 20))) return null;
          return titre && source ? { titre, lieu: court(q.lieu, 80), annee: court(q.annee, 20), source } : null;
        })
        .filter((r): r is Realisation => r !== null)
        .slice(0, LIMITES.realisations),
    },
    nonTrouve: lignesNonTrouve(liste(d.nonTrouve), juge),
    note: libre(d.note, 300, juge),
    complet: d.complet !== false,
    lectureGratuite: libre(d.lectureGratuite, 300),
    essaye: essaisLus(d.essaye),
    lignesEcartees: Math.min(100, (Number.isInteger(d.lignesEcartees) && (d.lignesEcartees as number) > 0 ? (d.lignesEcartees as number) : 0) + juge.ecartees),
  };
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
  const r = d.registre;
  return !r.officiel && !r.forme && !r.capital && !r.dateInscription && !r.siege && r.personnes.length === 0 && !d.bureau.taille && d.bureau.specialites.length === 0 && d.bureau.realisations.length === 0;
}

/** Une recherche complète plus récente que cela : « Mettre à jour » demande une confirmation avant de relancer l'IA. */
export const DELAI_CONFIRMATION_MS = 7 * 86_400_000;

/** La dernière recherche complète date-t-elle de moins de sept jours ? */
export function rechercheCompleteRecente(le: string | null | undefined, maintenant = Date.now()): boolean {
  const t = le ? new Date(le).getTime() : NaN;
  return Number.isFinite(t) && maintenant - t < DELAI_CONFIRMATION_MS;
}
