// Rail des chantiers (module pur) : les étapes, les états hors du rail, ce qui bloque, les listes des nombres du jour, et la
// lecture typée des réponses de chantiers_rail et chantiers_chiffres (migration 20261115100000_rail_des_chantiers.sql).
// La définition de chaque étape et de chaque nombre est en base, et nulle part ailleurs : ce module ne fait que nommer et
// vérifier ce qu'elle rend. Aucun écran ici.

/** Les cinq étapes du rail, dans l'ordre. rang : celui de chantiers_rail. */
export const ETAPES = [
  { code: "nouveau", rang: 1, libelle: "Nouveau", pluriel: "Nouveaux" },
  { code: "garde", rang: 2, libelle: "Gardé", pluriel: "Gardés" },
  { code: "contacte", rang: 3, libelle: "Contacté", pluriel: "Contactés" },
  { code: "devis", rang: 4, libelle: "Devis", pluriel: "Devis" },
  { code: "signe", rang: 5, libelle: "Signé", pluriel: "Signés" },
] as const;

export type Etape = (typeof ETAPES)[number]["code"];

/** Ce qui met un chantier hors du rail. */
export const HORS_RAIL = {
  perdu: "Perdu",
  mis_de_cote: "Mis de côté",
  ecarte: "Écarté",
  plus_tard: "Plus tard",
  clos: "Fermé sans décision",
  reserve: "Pas encore du jour",
} as const;

export type HorsRail = keyof typeof HORS_RAIL;

/** Ce qui bloque un chantier (une ligne n'en porte qu'un : le plus gênant de son étape). */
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

/** Comment se trie un Nouveau : offre à rendre d'ici deux jours, à mettre de côté en bloc, ou un par un. */
export type Tri = "offre_urgente" | "en_bloc" | "un_par_un";

export type Sorte = "enquete" | "appel_offres" | "devis_plans";

export type Liasse = "autre_metier" | "sans_contact" | "installateur";

export type EcheanceType = "questions" | "offre" | "fin_enquete" | "relance" | "validite" | "debut_travaux";

/** Une ligne de chantiers_rail : un chantier, pour le choix d'entreprises de la lecture. Dates AAAA-MM-JJ, instants ISO. */
export type LigneChantier = {
  /** « p:<projet> », ou « q:<devis ou groupe de devis> » pour un devis sur plans sans projet. */
  cle: string;
  projectId: string | null;
  /** Le devis le plus avancé du chantier, ou le devis sans projet. */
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
  questions: string | null;
  relance: string | null;
  /** Comment c'est parti : app, messagerie, courrier, telephone (lettre) ; email, lien, main_propre (devis). */
  envoiPar: string | null;
  /** Entrée dans l'étape (ou dans l'état hors du rail). */
  entreLe: string | null;
  trous: number;
  prixManquants: number;
  liasse: Liasse | null;
  tri: Tri | null;
  aRendre: boolean;
  aRelire: boolean;
  enAttenteInfos: boolean;
  devisAEnvoyer: boolean;
  relanceAFaire: boolean;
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
  en_attente_infos: boolean | null;
  devis_a_envoyer: boolean | null;
  relance_a_faire: boolean | null;
};

const CODES_ETAPES = new Set<string>(ETAPES.map((e) => e.code));
const TRIS = new Set<string>(["offre_urgente", "en_bloc", "un_par_un"]);
const SORTES = new Set<string>(["enquete", "appel_offres", "devis_plans"]);
const LIASSES = new Set<string>(["autre_metier", "sans_contact", "installateur"]);
const ECHEANCES = new Set<string>(["questions", "offre", "fin_enquete", "relance", "validite", "debut_travaux"]);

function code<T extends string>(value: string | null, known: ReadonlySet<string> | Record<string, unknown>, what: string): T | null {
  if (value === null) return null;
  const ok = known instanceof Set ? known.has(value) : Object.hasOwn(known, value);
  if (!ok) throw new Error(`chantiers_rail : ${what} inconnu « ${value} »`);
  return value as T;
}

/**
 * Ligne typée. Un code inconnu (étape, blocage, tri…) lève une erreur : la base et ce module ont changé l'un sans l'autre,
 * mieux vaut le voir que d'afficher une étape fausse.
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
    trous: row.trous ?? 0,
    prixManquants: row.prix_manquants ?? 0,
    liasse: code<Liasse>(row.liasse_regle, LIASSES, "liasse"),
    tri: code<Tri>(row.tri, TRIS, "tri"),
    aRendre: row.a_rendre === true,
    aRelire: row.a_relire === true,
    enAttenteInfos: row.en_attente_infos === true,
    devisAEnvoyer: row.devis_a_envoyer === true,
    relanceAFaire: row.relance_a_faire === true,
  };
}

/** Les nombres du jour (chantiers_chiffres), un par sujet. Chacun compte des chantiers, pas des lettres ni des entreprises. */
export type ChiffresDuJour = {
  /** Appels d'offres Nouveau ou Gardé dont l'offre n'est pas partie, délai à venir au plus tard après-demain. */
  offresARendre: number;
  /** Partie Nouveau de offresARendre : appels d'offres pas encore décidés. */
  offresADecider: number;
  /** Nouveaux chantiers à trier un par un (ni offre urgente, ni groupe). */
  aTrier: number;
  /** Nouveaux chantiers à mettre de côté en bloc (les groupes), et le nombre de groupes. */
  enBloc: number;
  groupes: number;
  enBlocAutreMetier: number;
  enBlocSansContact: number;
  /** Chantiers dont une lettre ou une offre complète attend d'être relue et envoyée. */
  aRelire: number;
  /** Chantiers dont une lettre ou une offre attend un destinataire ou des informations (pas prête). */
  enAttenteInfos: number;
  /** Chantiers dont un devis sur plans est prêt (lu) mais pas envoyé. */
  devisAEnvoyer: number;
  /** Chantiers dont une relance est à faire (date passée ou relance préparée à valider). */
  relances: number;
  etapes: Record<Etape, number>;
  horsRail: Record<HorsRail, number>;
};

function entier(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new Error(`chantiers_chiffres : ${what} manquant`);
  return value;
}

/** Réponse typée de chantiers_chiffres ; une clé absente ou abîmée lève une erreur (aucun nombre inventé). */
export function lireChiffres(json: unknown): ChiffresDuJour {
  const o = (json ?? {}) as Record<string, unknown>;
  const etapes = (o.etapes ?? {}) as Record<string, unknown>;
  const hors = (o.hors_rail ?? {}) as Record<string, unknown>;
  return {
    offresARendre: entier(o.offres_a_rendre, "offres_a_rendre"),
    offresADecider: entier(o.offres_a_decider, "offres_a_decider"),
    aTrier: entier(o.a_trier, "a_trier"),
    enBloc: entier(o.en_bloc, "en_bloc"),
    groupes: entier(o.groupes, "groupes"),
    enBlocAutreMetier: entier(o.en_bloc_autre_metier, "en_bloc_autre_metier"),
    enBlocSansContact: entier(o.en_bloc_sans_contact, "en_bloc_sans_contact"),
    aRelire: entier(o.a_relire, "a_relire"),
    enAttenteInfos: entier(o.en_attente_infos, "en_attente_infos"),
    devisAEnvoyer: entier(o.devis_a_envoyer, "devis_a_envoyer"),
    relances: entier(o.relances, "relances"),
    etapes: Object.fromEntries(ETAPES.map((e) => [e.code, entier(etapes[e.code], `etapes.${e.code}`)])) as Record<Etape, number>,
    horsRail: Object.fromEntries(
      (Object.keys(HORS_RAIL) as HorsRail[]).map((h) => [h, entier(hors[h], `hors_rail.${h}`)]),
    ) as Record<HorsRail, number>,
  };
}

/**
 * La liste de chaque nombre : la colonne de chantiers_rail et la valeur qu'elle doit avoir (les mêmes conditions que
 * chantiers_chiffres). Une page qui affiche un nombre et sa liste lit la liste par ce filtre, jamais par une règle à elle.
 */
export const LISTES = {
  offres_a_rendre: { colonne: "a_rendre", valeur: true },
  offres_a_decider: { colonne: "tri", valeur: "offre_urgente" },
  a_trier: { colonne: "tri", valeur: "un_par_un" },
  en_bloc: { colonne: "tri", valeur: "en_bloc" },
  a_relire: { colonne: "a_relire", valeur: true },
  en_attente_infos: { colonne: "en_attente_infos", valeur: true },
  devis_a_envoyer: { colonne: "devis_a_envoyer", valeur: true },
  relances: { colonne: "relance_a_faire", valeur: true },
  nouveau: { colonne: "etape", valeur: "nouveau" },
  garde: { colonne: "etape", valeur: "garde" },
  contacte: { colonne: "etape", valeur: "contacte" },
  devis: { colonne: "etape", valeur: "devis" },
  signe: { colonne: "etape", valeur: "signe" },
  perdu: { colonne: "hors_rail", valeur: "perdu" },
  mis_de_cote: { colonne: "hors_rail", valeur: "mis_de_cote" },
  ecarte: { colonne: "hors_rail", valeur: "ecarte" },
  plus_tard: { colonne: "hors_rail", valeur: "plus_tard" },
  clos: { colonne: "hors_rail", valeur: "clos" },
  reserve: { colonne: "hors_rail", valeur: "reserve" },
} as const satisfies Record<string, { colonne: keyof LigneBrute; valeur: string | boolean }>;

export type Liste = keyof typeof LISTES;

const CHAMP: Record<(typeof LISTES)[Liste]["colonne"], keyof LigneChantier> = {
  a_rendre: "aRendre",
  tri: "tri",
  a_relire: "aRelire",
  en_attente_infos: "enAttenteInfos",
  devis_a_envoyer: "devisAEnvoyer",
  relance_a_faire: "relanceAFaire",
  etape: "etape",
  hors_rail: "horsRail",
};

/** La ligne est-elle dans la liste ? Même condition que le filtre LISTES (pour répartir un rail déjà lu). */
export function appartient(ligne: LigneChantier, liste: Liste): boolean {
  const { colonne, valeur } = LISTES[liste];
  return ligne[CHAMP[colonne]] === valeur;
}

/** « Informations manquantes (3) », « Prix manquant (1) », sinon le libellé seul ; null sans blocage. */
export function libelleBlocage(ligne: Pick<LigneChantier, "blocage" | "trous" | "prixManquants">): string | null {
  if (!ligne.blocage) return null;
  const libelle = BLOCAGES[ligne.blocage];
  if (ligne.blocage === "infos_manquantes" && ligne.trous > 0) return `${libelle} (${ligne.trous})`;
  if (ligne.blocage === "prix_manquant" && ligne.prixManquants > 0) return `${libelle} (${ligne.prixManquants})`;
  return libelle;
}
