// Rail des chantiers (module pur) : les étapes, les états hors du rail, ce qui bloque, les listes des nombres du jour, et la
// lecture typée des réponses de chantiers_rail et chantiers_page (migration 20261115100000_rail_des_chantiers.sql).
// La définition de chaque étape, de chaque liste et de chaque nombre est en base, et nulle part ailleurs : chaque ligne dit
// elle-même à quelles listes elle appartient (listes). Ce module ne fait que nommer et vérifier ce que la base rend.

/** Les cinq étapes du rail, dans l'ordre. rang : celui de chantiers_rail. */
export const ETAPES = [
  { code: "nouveau", rang: 1, libelle: "Nouveau", pluriel: "Nouveaux" },
  { code: "garde", rang: 2, libelle: "Gardé", pluriel: "Gardés" },
  { code: "contacte", rang: 3, libelle: "Contacté", pluriel: "Contactés" },
  { code: "devis", rang: 4, libelle: "Devis", pluriel: "Devis" },
  { code: "signe", rang: 5, libelle: "Signé", pluriel: "Signés" },
] as const;

export type Etape = (typeof ETAPES)[number]["code"];

/**
 * Ce qui met un chantier hors du rail, par priorité.
 *   en_bloc     : dans un groupe du Tri (« Lot d'un autre métier », « Sans personne à joindre ») : l'écran propose de le
 *                 mettre de côté en bloc (decide_liasse vise exactement ces chantiers) ;
 *   hors_metier : appel d'offres du jour dont aucun lot officiel n'est du métier de l'entreprise choisie, mais de celui
 *                 d'une autre entreprise du groupe : rien à décider pour elle, une simple information, jamais de décision en
 *                 bloc (ce serait l'écarter pour l'autre entreprise).
 */
export const HORS_RAIL = {
  perdu: "Perdu",
  delai_passe: "Délai passé",
  mis_de_cote: "Mis de côté",
  ecarte: "Écarté",
  plus_tard: "Plus tard",
  en_bloc: "À mettre de côté",
  hors_metier: "Lot d'une autre entreprise",
  clos: "Fermé sans décision",
  reserve: "Délai encore loin",
} as const;

export type HorsRail = keyof typeof HORS_RAIL;

/** Groupes de chantiers à mettre de côté en bloc (et le signalement « installateur », qui reste à trier un par un). */
export const GROUPES = {
  autre_metier: "Lot d'un autre métier",
  sans_contact: "Sans personne à joindre",
  installateur: "Auteur : une entreprise du bâtiment",
} as const;

export type Groupe = keyof typeof GROUPES;

/** Ce qui bloque un chantier (une ligne n'en porte qu'un : celui de l'entreprise qui donne son étape au chantier). */
export const BLOCAGES = {
  lettre_a_preparer: "Lettre à préparer",
  delai_passe: "Délai passé",
  sans_destinataire: "Destinataire à trouver",
  infos_manquantes: "Informations manquantes",
  fiche_incomplete: "Fiche de l'entreprise incomplète",
  texte_vide: "Texte à écrire",
  en_redaction: "Lettre en rédaction",
  erreur_redaction: "La rédaction a échoué",
  relance_due: "Relance à faire",
  relance_a_dater: "Pas de date de relance",
  lecture_en_cours: "Lecture des plans en cours",
  erreur_lecture: "La lecture des plans a échoué",
  prix_manquant: "Prix manquant",
  devis_non_envoye: "Pas envoyé",
} as const;

export type Blocage = keyof typeof BLOCAGES;

/** Comment se décide un Nouveau : offre à rendre d'ici deux jours, ou chantier à trier un par un. */
export type Tri = "offre_urgente" | "un_par_un";

export type Sorte = "enquete" | "appel_offres" | "devis_plans";

export type EcheanceType = "questions" | "offre" | "fin_enquete" | "relance" | "validite" | "debut_travaux";

/**
 * Les listes : une par nombre du jour, puis les étapes et les états hors du rail. Une ligne appartient à une liste quand la
 * base l'y met (chantiers_rail.listes) ; chaque nombre compte les lignes de sa liste.
 */
export const LISTES = [
  "offres_a_rendre",
  "offres_a_decider",
  "a_trier",
  "a_relire",
  "questions_a_envoyer",
  "en_attente_infos",
  "devis_a_envoyer",
  "devis_a_completer",
  "relances",
  ...ETAPES.map((e) => e.code),
  ...(Object.keys(HORS_RAIL) as HorsRail[]),
] as const;

export type Liste = (typeof LISTES)[number];

/** Une ligne de chantiers_rail : un chantier, pour le choix d'entreprises de la lecture. Dates AAAA-MM-JJ, instants ISO. */
export type LigneChantier = {
  /** « p:<projet> », ou « q:<devis ou groupe de devis> » pour un devis sur plans sans projet. */
  cle: string;
  projectId: string | null;
  /** Le devis de l'entreprise qui donne son étape au chantier, sinon le plus récent, ou le devis sans projet. */
  quoteId: string | null;
  /** Nul quand le chantier est hors du rail. */
  etape: Etape | null;
  horsRail: HorsRail | null;
  /** 1 à 5 sur le rail, 0 hors du rail. */
  rang: number;
  /** Précision de l'étape (« pret », « a_poster », « questions_pretes », « lu »…), lue telle quelle. */
  sousEtat: string | null;
  blocage: Blocage | null;
  /** Entreprises choisies que la ligne concerne, à son étape. */
  entreprises: string[];
  sorte: Sorte;
  canton: string | null;
  commune: string | null;
  titre: string | null;
  architecte: string | null;
  client: string | null;
  echeance: { type: EcheanceType; jour: string; instant: string | null } | null;
  finEnquete: string | null;
  delaiOffre: string | null;
  /** Prochain délai de questions (à partir d'aujourd'hui). */
  questions: string | null;
  relance: string | null;
  /** Comment c'est parti : app, messagerie, courrier, telephone (lettre) ; email, lien, main_propre (devis). */
  envoiPar: string | null;
  /** Entrée dans l'étape (ou dans l'état hors du rail). */
  entreLe: string | null;
  /** Informations à compléter dans la lettre de l'entreprise qui donne son étape au chantier. */
  aCompleter: number;
  prixManquants: number;
  groupe: Groupe | null;
  tri: Tri | null;
  aRendre: boolean;
  aRelire: boolean;
  questionsAEnvoyer: boolean;
  enAttenteInfos: boolean;
  devisAEnvoyer: boolean;
  devisACompleter: boolean;
  relanceAFaire: boolean;
  listes: Liste[];
};

/** Ligne brute de chantiers_rail (les types générés disent tout non nul : la fonction rend des nuls). */
export type LigneBrute = {
  cle: string;
  project_id: string | null;
  quote_id: string | null;
  etape: string | null;
  hors_rail: string | null;
  rang: number;
  sous_etat: string | null;
  blocage: string | null;
  company_ids: string[] | null;
  sorte: string;
  canton: string | null;
  commune: string | null;
  titre: string | null;
  architecte: string | null;
  client: string | null;
  echeance_type: string | null;
  echeance_on: string | null;
  echeance_at: string | null;
  inquiry_end: string | null;
  offer_deadline: string | null;
  questions_on: string | null;
  relance_on: string | null;
  sent_via: string | null;
  entre_le: string | null;
  trous: number | null;
  prix_manquants: number | null;
  liasse_regle: string | null;
  tri: string | null;
  a_rendre: boolean | null;
  a_relire: boolean | null;
  questions_a_envoyer: boolean | null;
  en_attente_infos: boolean | null;
  devis_a_envoyer: boolean | null;
  devis_a_completer: boolean | null;
  relance_a_faire: boolean | null;
  listes: string[] | null;
};

const CODES_ETAPES = new Set<string>(ETAPES.map((e) => e.code));
const TRIS = new Set<string>(["offre_urgente", "un_par_un"]);
const SORTES = new Set<string>(["enquete", "appel_offres", "devis_plans"]);
const ECHEANCES = new Set<string>(["questions", "offre", "fin_enquete", "relance", "validite", "debut_travaux"]);
const CODES_LISTES = new Set<string>(LISTES);

function code<T extends string>(value: string | null, known: ReadonlySet<string> | Record<string, unknown>, what: string): T | null {
  if (value === null) return null;
  const ok = known instanceof Set ? known.has(value) : Object.hasOwn(known, value);
  if (!ok) throw new Error(`chantiers_rail : ${what} inconnu « ${value} »`);
  return value as T;
}

/**
 * Ligne typée. Un code inconnu (étape, blocage, liste…) lève une erreur : la base et ce module ont changé l'un sans
 * l'autre, mieux vaut le voir que d'afficher une étape fausse.
 */
export function lireLigne(row: LigneBrute): LigneChantier {
  const etape = code<Etape>(row.etape, CODES_ETAPES, "étape");
  const horsRail = code<HorsRail>(row.hors_rail, HORS_RAIL, "état hors du rail");
  if ((etape === null) === (horsRail === null)) throw new Error(`chantiers_rail : ${row.cle} doit avoir une étape ou un état hors du rail`);
  const type = code<EcheanceType>(row.echeance_type, ECHEANCES, "échéance");
  return {
    cle: row.cle,
    projectId: row.project_id,
    quoteId: row.quote_id,
    etape,
    horsRail,
    rang: row.rang,
    sousEtat: row.sous_etat,
    blocage: code<Blocage>(row.blocage, BLOCAGES, "blocage"),
    entreprises: row.company_ids ?? [],
    sorte: code<Sorte>(row.sorte, SORTES, "sorte") ?? "enquete",
    canton: row.canton,
    commune: row.commune,
    titre: row.titre,
    architecte: row.architecte,
    client: row.client,
    echeance: type && row.echeance_on ? { type, jour: row.echeance_on, instant: row.echeance_at } : null,
    finEnquete: row.inquiry_end,
    delaiOffre: row.offer_deadline,
    questions: row.questions_on,
    relance: row.relance_on,
    envoiPar: row.sent_via,
    entreLe: row.entre_le,
    aCompleter: row.trous ?? 0,
    prixManquants: row.prix_manquants ?? 0,
    groupe: code<Groupe>(row.liasse_regle, GROUPES, "groupe"),
    tri: code<Tri>(row.tri, TRIS, "tri"),
    aRendre: row.a_rendre === true,
    aRelire: row.a_relire === true,
    questionsAEnvoyer: row.questions_a_envoyer === true,
    enAttenteInfos: row.en_attente_infos === true,
    devisAEnvoyer: row.devis_a_envoyer === true,
    devisACompleter: row.devis_a_completer === true,
    relanceAFaire: row.relance_a_faire === true,
    listes: (row.listes ?? []).map((l) => code<Liste>(l, CODES_LISTES, "liste") as Liste),
  };
}

/** La ligne peut-elle être mise de côté en bloc (groupe du Tri) ? Seulement « à mettre de côté », jamais un lot d'une autre entreprise. */
export function decidableEnBloc(ligne: Pick<LigneChantier, "horsRail">): boolean {
  return ligne.horsRail === "en_bloc";
}

/** La ligne est-elle dans la liste ? Lu sur la ligne elle-même (la base l'y a mise), jamais recalculé ici. */
export function appartient(ligne: Pick<LigneChantier, "listes">, liste: Liste): boolean {
  return ligne.listes.includes(liste);
}

/** Les nombres du jour (chantiers_page.chiffres), un par sujet. Chacun compte des chantiers, pas des lettres ni des entreprises. */
export type ChiffresDuJour = {
  /** Appels d'offres Nouveau ou Gardé dont l'offre n'est pas partie, délai à venir au plus tard après-demain. */
  offresARendre: number;
  /** Partie Nouveau de offresARendre : appels d'offres pas encore décidés. */
  offresADecider: number;
  /** Les autres Nouveaux, à trier un par un. Nouveau = offresADecider + aTrier. */
  aTrier: number;
  /** Lettres ou offres complètes à relire et envoyer. */
  aRelire: number;
  /** Offres dont les questions à l'adjudicateur sont complètes et peuvent partir, et le délai de questions le plus proche. */
  questionsAEnvoyer: number;
  questionsProchainDelai: string | null;
  /** Lettres ou offres qui attendent un destinataire ou des informations (pas prêtes). */
  enAttenteInfos: number;
  /** Devis sur plans prêts mais pas envoyés, et ceux qui attendent un prix. */
  devisAEnvoyer: number;
  devisACompleter: number;
  /** Relances à faire (date passée ou relance préparée à valider). */
  relances: number;
  /** Chantiers du jour à mettre de côté en bloc (groupes du Tri, hors du rail), et leurs groupes avec le délai le plus proche. */
  enBloc: number;
  groupes: { groupe: Groupe; n: number; prochaineEcheance: string | null }[];
  etapes: Record<Etape, number>;
  horsRail: Record<HorsRail, number>;
};

function entier(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new Error(`chantiers_page : ${what} manquant`);
  return value;
}

function jourOuNul(value: unknown, what: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`chantiers_page : ${what} abîmé`);
  return value;
}

/** Nombres typés ; une clé absente ou abîmée lève une erreur (aucun nombre inventé). */
export function lireChiffres(json: unknown): ChiffresDuJour {
  const o = (json ?? {}) as Record<string, unknown>;
  const etapes = (o.etapes ?? {}) as Record<string, unknown>;
  const hors = (o.hors_rail ?? {}) as Record<string, unknown>;
  if (!Array.isArray(o.groupes_detail)) throw new Error("chantiers_page : groupes_detail manquant");
  return {
    offresARendre: entier(o.offres_a_rendre, "offres_a_rendre"),
    offresADecider: entier(o.offres_a_decider, "offres_a_decider"),
    aTrier: entier(o.a_trier, "a_trier"),
    aRelire: entier(o.a_relire, "a_relire"),
    questionsAEnvoyer: entier(o.questions_a_envoyer, "questions_a_envoyer"),
    questionsProchainDelai: jourOuNul(o.questions_prochain_delai, "questions_prochain_delai"),
    enAttenteInfos: entier(o.en_attente_infos, "en_attente_infos"),
    devisAEnvoyer: entier(o.devis_a_envoyer, "devis_a_envoyer"),
    devisACompleter: entier(o.devis_a_completer, "devis_a_completer"),
    relances: entier(o.relances, "relances"),
    enBloc: entier(o.en_bloc, "en_bloc"),
    groupes: (o.groupes_detail as Record<string, unknown>[]).map((g) => ({
      groupe: code<Groupe>(typeof g.groupe === "string" ? g.groupe : null, GROUPES, "groupe") as Groupe,
      n: entier(g.n, "groupes_detail.n"),
      prochaineEcheance: jourOuNul(g.prochaine_echeance, "groupes_detail.prochaine_echeance"),
    })),
    etapes: Object.fromEntries(ETAPES.map((e) => [e.code, entier(etapes[e.code], `etapes.${e.code}`)])) as Record<Etape, number>,
    horsRail: Object.fromEntries(
      (Object.keys(HORS_RAIL) as HorsRail[]).map((h) => [h, entier(hors[h], `hors_rail.${h}`)]),
    ) as Record<HorsRail, number>,
  };
}

/** « Informations manquantes (3) », « Prix manquant (1) », sinon le libellé seul ; null sans blocage. */
export function libelleBlocage(ligne: Pick<LigneChantier, "blocage" | "aCompleter" | "prixManquants">): string | null {
  if (!ligne.blocage) return null;
  const libelle = BLOCAGES[ligne.blocage];
  if (ligne.blocage === "infos_manquantes" && ligne.aCompleter > 0) return `${libelle} (${ligne.aCompleter})`;
  if (ligne.blocage === "prix_manquant" && ligne.prixManquants > 0) return `${libelle} (${ligne.prixManquants})`;
  return libelle;
}
