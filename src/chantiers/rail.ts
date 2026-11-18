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
  delai_passe: "Délai manqué",
  mis_de_cote: "Mis de côté",
  ecarte: "Écarté",
  plus_tard: "Plus tard",
  en_bloc: "À mettre de côté",
  hors_metier: "Lot d'une autre entreprise",
  clos: "Fermé sans décision",
  reserve: "Pas encore à trier",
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
  en_redaction: "La lettre se rédige",
  erreur_redaction: "La rédaction a échoué",
  relance_due: "Relance à faire",
  relance_a_dater: "Pas de date de relance",
  lecture_en_cours: "Lecture des plans en cours",
  erreur_lecture: "La lecture des plans a échoué",
  // Migration 20261117510000 : les plans d'un devis se préparent avant la lecture, ou leur préparation a échoué (les mots de la
  // page du devis, lectureDuDevis).
  preparation_en_cours: "Les plans se préparent",
  erreur_preparation: "La préparation des plans a échoué",
  prix_manquant: "Prix manquant",
  devis_non_envoye: "Pas envoyé",
} as const;

export type Blocage = keyof typeof BLOCAGES;

/** Comment se décide un Nouveau : offre à rendre d'ici deux jours, ou chantier à trier un par un. */
export type Tri = "offre_urgente" | "un_par_un";

export type Sorte = "enquete" | "appel_offres" | "devis_plans";

export type EcheanceType = "questions" | "offre" | "fin_enquete" | "relance" | "validite" | "debut_travaux";

/** Pertinence d'une entreprise pour un chantier, d'après l'analyse (project_matches : 3, 2, 1). */
export type Pertinence = "tres_pertinent" | "pertinent" | "possible";

export const PERTINENCES: Record<Pertinence, string> = {
  tres_pertinent: "Très pertinent",
  pertinent: "Pertinent",
  possible: "Possible",
};

/** Une entreprise que le chantier concerne, quel que soit le choix d'entreprises (chantiers_page.entreprises_chantier). */
export type EntrepriseConcernee = {
  id: string;
  /** Score de l'analyse (3, 2, 1) ; nul si elle n'y est que par un brouillon, un message, un devis ou une décision. */
  score: number | null;
  pertinence: Pertinence | null;
  active: boolean;
  /** Cochée par défaut au Tri (active, score 2 ou plus) : une décision « garder » doit la proposer. */
  cochee: boolean;
  /** Elle a un brouillon, un message commun, un devis ou une décision « garder » sur ce chantier. */
  objet: boolean;
  /**
   * Pourquoi elle n'est pas cochée (nul : cochée) : inactive ; deja_envoye (elle a déjà un envoi sur ce chantier) ;
   * hors_metier (appel d'offres dont aucun lot officiel n'est de ses métiers) ; peu_pertinente (score sous 2, ou aucun).
   */
  nonCochee: NonCochee | null;
  /**
   * La décision du Tri qui vaut pour elle (la sienne, sinon celle de tout le chantier ; « non_retenue » : gardé par l'ancien
   * Tri pour d'autres entreprises), et le geste qui l'a écrite. Absents d'une ligne lue sans chantiers_page.
   */
  decision?: "garder" | "ecarter" | "plus_tard" | "non_retenue" | null;
  geste?: string | null;
};

export type NonCochee = "inactive" | "deja_envoye" | "hors_metier" | "peu_pertinente";

export const NON_COCHEES: Record<NonCochee, string> = {
  inactive: "Entreprise inactive",
  deja_envoye: "Déjà contacté par elle",
  hors_metier: "Lot d'une autre entreprise",
  peu_pertinente: "Peu pertinent pour elle",
};

/** Statuts d'un devis sur une ligne (mêmes mots que le sous-état d'une ligne Devis). */
export const STATUTS_DEVIS = [
  // Migration 20261117510000 : les plans se préparent (avant la lecture), ou leur préparation a échoué.
  "preparation",
  "erreur_preparation",
  "lecture",
  "erreur_lecture",
  "a_completer",
  "pret",
  // Migration 20261117210000 : devis envoyé puis corrigé, à renvoyer ; e-mail du devis réservé, pas encore confirmé.
  "a_renvoyer",
  "envoi_en_suspens",
  "envoye",
  "lu",
  "signe",
  "perdu",
] as const;

export type StatutDevis = (typeof STATUTS_DEVIS)[number];

/** Ce qui manque à la lettre ou à l'offre à ouvrir (ligne « en attente d'informations »). */
export type Manques = {
  destinataire: boolean;
  /** Renseignements vides de la fiche de l'entreprise (offre). */
  fiche: number;
  /** Informations « [à compléter] » dans le texte. */
  texte: number;
};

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
  "offres_gardees_a_rendre",
  "messages_clients",
  // Lot 13 : avis encore à trier pour au moins une entreprise, fin proche (7 jours), arrivés à la collecte du matin.
  "encore_a_trier",
  "fin_proche",
  "nouveaux_du_matin",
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
  /** Heure limite de l'offre, instant ISO (jamais un jour : le jour est delaiOffreJour). */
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
  // Lot 1c ---------------------------------------------------------------------------------------------------------
  /** Offre à rendre d'ici après-demain déjà gardée (sinon, si aRendre, pas encore décidée). */
  offreGardee: boolean;
  /**
   * Appel d'offres : jour (AAAA-MM-JJ, Zurich) où rendre l'offre et heure limite (« 11:00 »). Une heure limite à minuit pile
   * donne le jour d'avant et « 24:00 » : rendre avant la fin de ce jour (l'écran écrit « avant minuit »). Nuls pour une enquête.
   */
  delaiOffreJour: string | null;
  delaiOffreHeure: string | null;
  /** Appel d'offres Nouveau ou Gardé : la prochaine des deux échéances (questions, sinon offre) ; nul une fois l'offre partie. */
  prochainDelai: "questions" | "offre" | null;
  /** Ce qui se fait, en quelques mots, tiré du résumé de l'analyse ; nul si rien de court n'existe (garder titre). Lu par
   *  chantiers_page pour les lignes qu'elle rend, comme lots et logements. */
  titreCourt: string | null;
  /** Lots officiels en clair (« 283 Faux-plafonds »). */
  lots: string[];
  /** Taille donnée par l'analyse, et nombre de logements cité dans le résumé (chantiers_page). */
  taille: "petit" | "moyen" | "grand" | null;
  logements: number | null;
  /** Le devis de la ligne (quoteId) : numéro, statut, hors taxe, TTC enregistré (signé en ligne), prix manquants. */
  /** statut nul : un statut que ce module ne connaît pas encore (journalisé), montré comme un devis en cours. */
  devis: { numero: string; statut: StatutDevis | null; ht: number | null; ttc: number | null; prixManquants: number } | null;
  /**
   * Le montant gagné hors taxes d'une ligne Signé (chantiers_page.signe_ht, 20261117460000) : les devis gagnés au montant du mur,
   * les lettres et offres gagnées d'une entreprise sans devis gagné sur le chantier, une fois par entreprise. Nul hors de Signé
   * ou sans montant noté. Différent de devis.ht (le montant du devis de la ligne) : jamais additionné à lui.
   */
  signeHt: number | null;
  /** La lettre ou l'offre à ouvrir (brouillon ou message commun) et ce qui lui manque. */
  lettre: { id: string; sorte: "offre" | "prise_de_contact" | "message_commun"; manques: Manques } | null;
  /** Toutes les entreprises que le chantier concerne, quel que soit le choix (lu par chantiers_page ; vide sinon). */
  entreprisesChantier: EntrepriseConcernee[];
  pertinenceMax: number | null;
  /**
   * Messages de clients sans réponse sur les devis du chantier (entreprises actives choisies) : combien, le plus ancien
   * (instant ISO), et le devis à ouvrir (celui du plus ancien). Jamais le texte. Nul si aucun.
   */
  messageClient: { nombre: number; depuis: string; devisId: string } | null;
  /** Note qui range la ligne (0 à 5 ; la meilleure des entreprises choisies) ; null : pas encore notée. */
  noteTri: number | null;
  /** Se termine bientôt (fin d'enquête ou délai d'offre dans les 7 jours). */
  finProche: boolean;
  /** Arrivé à la collecte du matin. */
  nouveauDuMatin: boolean;
  /** La note de chaque entreprise active (ordre des noms), avec sa raison en mots simples ; vide sur une ligne lue sans elle. */
  notes: NoteEntreprise[];
  /** Les décisions du Tri sur ce chantier (tout le chantier d'abord, puis chaque entreprise) ; vide sans décision. */
  decisions: DecisionLigne[];
  /** Les lettres et offres par entreprise du chantier (écartées comprises), avec leur canal ; vide sans lettre. */
  brouillons: BrouillonLigne[];
};

/** Une lettre ou une offre d'une entreprise, telle que chantiers_page la rend (brouillons[]). */
export type BrouillonLigne = {
  id: string;
  entreprise: string;
  statut: string;
  /** Comment elle part : e-mail, courrier, téléphone ; null pour une lettre d'avant le canal. */
  canal: "email" | "courrier" | "telephone" | null;
  envoiEnCours: boolean;
  envoyeLe: string | null;
};

/** Une décision du Tri telle que chantiers_page la rend (entreprise nulle : la ligne pour tout le chantier). */
export type DecisionLigne = {
  entreprise: string | null;
  decision: "garder" | "ecarter" | "plus_tard";
  /** Entreprises cochées par une décision « garder » pour tout le chantier. */
  cochees: string[];
  jusquAu: string | null;
  auPermis: boolean;
  decideLe: string | null;
  geste: string | null;
  /** Écarter : son motif (code) et sa précision. */
  motif: string | null;
  precision: string | null;
  /**
   * « Plus tard » revenu (report échu, ou permis délivré) : ce n'est plus une décision, l'entreprise a de nouveau l'avis à
   * trier. Drapeau rendu par la base (à venir) ; absent : false.
   */
  revenu: boolean;
};

/** Ligne brute de chantiers_rail (les types générés disent tout non nul : la fonction rend des nuls). */
/** La note d'une entreprise pour un avis (barème du patron : 5 métier sûr ou lot officiel … 0 rien). */
export type NoteEntreprise = {
  entreprise: string;
  nomCourt: string;
  note: number | null;
  raison: string | null;
  horsZone: boolean;
  /** L'entreprise n'est pas dans le choix de l'écran (montrée pour mémoire). */
  horsChoix: boolean;
  choisie: boolean;
};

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
  offre_gardee?: boolean | null;
  delai_offre_jour?: string | null;
  delai_offre_heure?: string | null;
  prochain_delai?: string | null;
  titre_court?: string | null;
  lots?: string[] | null;
  taille?: string | null;
  logements?: number | null;
  devis_numero?: string | null;
  devis_statut?: string | null;
  devis_ht?: number | string | null;
  devis_ttc?: number | string | null;
  /** 20261117460000 : le montant gagné (HT) d'une ligne Signé pour les entreprises de la ligne ; nul ailleurs. */
  signe_ht?: number | string | null;
  devis_prix_manquants?: number | null;
  lettre_id?: string | null;
  lettre_sorte?: string | null;
  manque_destinataire?: boolean | null;
  manque_fiche?: number | null;
  manque_texte?: number | null;
  entreprises_chantier?: unknown;
  pertinence_max?: number | null;
  message_client?: boolean | null;
  messages_clients?: number | null;
  message_client_depuis?: string | null;
  message_client_devis?: string | null;
  note_tri?: number | null;
  fin_proche?: boolean | null;
  nouveau_du_matin?: boolean | null;
  notes?: unknown;
  decisions?: unknown;
  brouillons?: unknown;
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
 * Un code de détail inconnu (statut de devis, blocage, liste, groupe, tri, échéance, taille…) : la base a appris un mot que
 * ce module ne connaît pas encore. Jamais toute la page par terre pour lui : il est journalisé (une fois par code) et la
 * ligne se montre avec un état neutre (null).
 */
const dejaSignales = new Set<string>();
function codeSouple<T extends string>(value: string | null, known: ReadonlySet<string> | Record<string, unknown>, what: string, cle: string): T | null {
  if (value === null) return null;
  const ok = known instanceof Set ? known.has(value) : Object.hasOwn(known, value);
  if (ok) return value as T;
  if (!dejaSignales.has(`${what}:${value}`)) {
    dejaSignales.add(`${what}:${value}`);
    console.error(`chantiers_rail : ${what} inconnu « ${value} » (ligne ${cle}) : montré comme neutre. Apprenez ce mot à src/chantiers/rail.ts.`);
  }
  return null;
}

const sansAccents = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").replace(/[\s\-–—,.]+/g, " ").trim().toLowerCase();

/** Le titre redit-il seulement le nom du client (« Marie Exemple », « Marie Exemple - ») ? */
function memeQueLeClient(titre: string | null, client: string | null): boolean {
  return Boolean(titre && client && sansAccents(titre) === sansAccents(client));
}

/**
 * Le titre d'une ligne. Un devis sans chantier a souvent pour titre le nom du client (devis vide créé avec le client seul) :
 * la liste le montrerait deux fois (en nom et en objet). Le titre de repli dit alors « Devis n° 2026-001 ».
 */
export function titreDeRepli(row: Pick<LigneBrute, "titre" | "client" | "devis_numero">): string | null {
  if (!memeQueLeClient(row.titre, row.client)) return row.titre;
  return row.devis_numero ? `Devis n° ${row.devis_numero}` : "Devis";
}

/**
 * Ligne typée. L'étape et l'état hors du rail sont la place de la ligne : inconnus, ils lèvent une erreur (lireLignes écarte
 * alors la ligne seule, journalisée, jamais toute la page). Un code de détail inconnu est neutre (codeSouple).
 */
export function lireLigne(row: LigneBrute): LigneChantier {
  const etape = code<Etape>(row.etape, CODES_ETAPES, "étape");
  const horsRail = code<HorsRail>(row.hors_rail, HORS_RAIL, "état hors du rail");
  if ((etape === null) === (horsRail === null)) throw new Error(`chantiers_rail : ${row.cle} doit avoir une étape ou un état hors du rail`);
  const type = codeSouple<EcheanceType>(row.echeance_type, ECHEANCES, "échéance", row.cle);
  return {
    cle: row.cle,
    projectId: row.project_id,
    quoteId: row.quote_id,
    etape,
    horsRail,
    rang: row.rang,
    sousEtat: row.sous_etat,
    blocage: codeSouple<Blocage>(row.blocage, BLOCAGES, "blocage", row.cle),
    entreprises: row.company_ids ?? [],
    sorte: codeSouple<Sorte>(row.sorte, SORTES, "sorte", row.cle) ?? "enquete",
    canton: row.canton,
    // Écrite proprement partout (« Genève », jamais « Genève , GE » ni « Morrens (VD), VD ») : voir communeLue.
    commune: communeLue(row.commune),
    titre: titreDeRepli(row),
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
    groupe: codeSouple<Groupe>(row.liasse_regle, GROUPES, "groupe", row.cle),
    tri: codeSouple<Tri>(row.tri, TRIS, "tri", row.cle),
    aRendre: row.a_rendre === true,
    aRelire: row.a_relire === true,
    questionsAEnvoyer: row.questions_a_envoyer === true,
    enAttenteInfos: row.en_attente_infos === true,
    devisAEnvoyer: row.devis_a_envoyer === true,
    devisACompleter: row.devis_a_completer === true,
    relanceAFaire: row.relance_a_faire === true,
    listes: (row.listes ?? []).flatMap((l) => codeSouple<Liste>(l, CODES_LISTES, "liste", row.cle) ?? []),
    offreGardee: row.offre_gardee === true,
    delaiOffreJour: row.delai_offre_jour ?? null,
    delaiOffreHeure: row.delai_offre_heure ?? null,
    prochainDelai: codeSouple<"questions" | "offre">(row.prochain_delai ?? null, PROCHAINS, "prochain délai", row.cle),
    titreCourt: memeQueLeClient(row.titre_court ?? null, row.client) ? null : (row.titre_court ?? null),
    lots: lireLots(row.lots),
    taille: codeSouple<"petit" | "moyen" | "grand">(row.taille ?? null, TAILLES, "taille", row.cle),
    logements: lireLogements(row.logements),
    devis:
      row.devis_numero && row.devis_statut
        ? {
            numero: row.devis_numero,
            statut: codeSouple<StatutDevis>(row.devis_statut, STATUTS, "statut de devis", row.cle),
            ht: montant(row.devis_ht),
            ttc: montant(row.devis_ttc),
            prixManquants: row.devis_prix_manquants ?? 0,
          }
        : null,
    signeHt: montant(row.signe_ht),
    lettre: row.lettre_id
      ? {
          id: row.lettre_id,
          sorte: lireSorteLettre(row.lettre_sorte),
          manques: { destinataire: row.manque_destinataire === true, fiche: row.manque_fiche ?? 0, texte: row.manque_texte ?? 0 },
        }
      : null,
    entreprisesChantier: lireEntreprises(row.entreprises_chantier),
    pertinenceMax: row.pertinence_max ?? null,
    messageClient:
      row.message_client === true
        ? lireMessageClient(row.messages_clients, row.message_client_depuis, row.message_client_devis)
        : null,
    noteTri: lireNote(row.note_tri),
    finProche: row.fin_proche === true,
    nouveauDuMatin: row.nouveau_du_matin === true,
    notes: lireNotes(row.notes),
    decisions: lireDecisions(row.decisions),
    brouillons: lireBrouillons(row.brouillons),
  };
}

/**
 * Les lignes d'une page : une ligne illisible (étape inconnue, contenu abîmé) est écartée seule et journalisée ; les autres
 * se montrent. Jamais « Les chantiers n'ont pas pu être lus » pour une seule ligne.
 */
export function lireLignes(rows: LigneBrute[]): LigneChantier[] {
  return rows.flatMap((row) => {
    try {
      return [lireLigne(row)];
    } catch (e) {
      console.error(`chantiers_rail : ligne ${row?.cle ?? "?"} écartée, illisible : ${(e as Error).message}`);
      return [];
    }
  });
}

/** Les lettres de la ligne ; une entrée sans identifiant ou sans entreprise est ignorée (jamais devinée). */
function lireBrouillons(value: unknown): BrouillonLigne[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("chantiers_page : brouillons abîmés");
  return value.flatMap((b: Record<string, unknown>) => {
    if (!b || typeof b.id !== "string" || typeof b.entreprise !== "string") return [];
    const canal = b.canal === "email" || b.canal === "courrier" || b.canal === "telephone" ? b.canal : null;
    return [
      {
        id: b.id,
        entreprise: b.entreprise,
        statut: typeof b.statut === "string" ? b.statut : "",
        canal,
        envoiEnCours: b.envoi_en_cours === true,
        envoyeLe: typeof b.envoye_le === "string" ? b.envoye_le : null,
      },
    ];
  });
}

/** Les décisions de la ligne ; une décision inconnue (« non_retenue » de l'ancien Tri) n'est pas une décision ici. */
function lireDecisions(value: unknown): DecisionLigne[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("chantiers_page : décisions abîmées");
  return value.flatMap((d: Record<string, unknown>) => {
    if (d === null || typeof d !== "object") throw new Error("chantiers_page : décision abîmée");
    if (d.decision !== "garder" && d.decision !== "ecarter" && d.decision !== "plus_tard") return [];
    return [
      {
        entreprise: typeof d.entreprise === "string" ? d.entreprise : null,
        decision: d.decision,
        cochees: Array.isArray(d.cochees) ? d.cochees.filter((c): c is string => typeof c === "string") : [],
        jusquAu: typeof d.jusqu_au === "string" ? d.jusqu_au : null,
        auPermis: d.au_permis === true,
        decideLe: typeof d.decide_le === "string" ? d.decide_le : null,
        geste: typeof d.geste === "string" ? d.geste : null,
        revenu: d.revenu === true,
        motif: typeof d.motif === "string" ? d.motif : null,
        precision: typeof d.precision === "string" && d.precision.trim() ? d.precision.trim() : null,
      },
    ];
  });
}

/** Une note de 0 à 5 ; null si absente ; autre chose : erreur (jamais devinée). */
function lireNote(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 5) throw new Error(`chantiers_page : note abîmée « ${String(value)} »`);
  return value;
}

function lireNotes(value: unknown): NoteEntreprise[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("chantiers_page : notes abîmées");
  return value.map((n: Record<string, unknown>) => {
    if (typeof n.entreprise !== "string" || typeof n.nom_court !== "string") throw new Error("chantiers_page : note sans entreprise");
    return {
      entreprise: n.entreprise,
      nomCourt: n.nom_court,
      note: lireNote(n.note),
      raison: typeof n.raison === "string" && n.raison.trim() ? n.raison.trim() : null,
      horsZone: n.hors_zone === true,
      horsChoix: n.hors_choix === true,
      choisie: n.choisie === true,
    };
  });
}

const STATUTS = new Set<string>(STATUTS_DEVIS);
const NON_COCHEES_CODES = new Set<string>(Object.keys(NON_COCHEES));
const DECISIONS_TRI = new Set<string>(["garder", "ecarter", "plus_tard", "non_retenue"]);

/** Sorte de la lettre à ouvrir : jamais devinée (nulle ou inconnue : erreur). */
function lireSorteLettre(value: string | null | undefined): "offre" | "prise_de_contact" | "message_commun" {
  const sorte = code<"offre" | "prise_de_contact" | "message_commun">(value ?? null, LETTRES, "lettre");
  if (sorte === null) throw new Error("chantiers_rail : lettre sans sorte");
  return sorte;
}

/** Lots en clair : une liste de textes, ou rien. */
function lireLots(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value) || value.some((l) => typeof l !== "string")) throw new Error("chantiers_page : lots abîmés");
  return value as string[];
}

/** Logements cités : un entier positif, ou nul. */
function lireLogements(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) throw new Error("chantiers_page : logements abîmés");
  return value;
}

/** Messages de clients sans réponse : nombre, plus ancien et devis, tous présents. */
function lireMessageClient(nombre: unknown, depuis: unknown, devis: unknown): { nombre: number; depuis: string; devisId: string } {
  if (typeof nombre !== "number" || !Number.isInteger(nombre) || nombre < 1 || typeof depuis !== "string" || typeof devis !== "string") {
    throw new Error("chantiers_rail : messages de clients abîmés");
  }
  return { nombre, depuis, devisId: devis };
}

const PROCHAINS = new Set<string>(["questions", "offre"]);
const TAILLES = new Set<string>(["petit", "moyen", "grand"]);
const LETTRES = new Set<string>(["offre", "prise_de_contact", "message_commun"]);

/** Montant numeric de PostgreSQL (nombre, ou texte selon le chemin de lecture) ; nul s'il n'y en a pas. */
function montant(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) throw new Error(`chantiers_rail : montant abîmé « ${value} »`);
  return n;
}

/** Entreprises concernées (chantiers_page) ; une entrée abîmée lève une erreur. */
function lireEntreprises(value: unknown): EntrepriseConcernee[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("chantiers_page : entreprises_chantier abîmé");
  return value.map((brut: unknown) => {
    const e = (brut ?? {}) as Record<string, unknown>;
    if (
      brut === null ||
      typeof brut !== "object" ||
      typeof e.id !== "string" ||
      typeof e.active !== "boolean" ||
      typeof e.cochee !== "boolean" ||
      typeof e.objet !== "boolean"
    ) {
      throw new Error("chantiers_page : entreprise concernée abîmée");
    }
    const score = typeof e.score === "number" ? e.score : null;
    return {
      id: e.id,
      score,
      pertinence: code<Pertinence>(typeof e.pertinence === "string" ? e.pertinence : null, PERTINENCES, "pertinence"),
      active: e.active,
      cochee: e.cochee,
      objet: e.objet,
      nonCochee: code<NonCochee>(typeof e.non_cochee === "string" ? e.non_cochee : null, NON_COCHEES_CODES, "raison de non-cochage"),
      decision: typeof e.decision === "string" && DECISIONS_TRI.has(e.decision) ? (e.decision as EntrepriseConcernee["decision"]) : null,
      geste: typeof e.geste === "string" ? e.geste : null,
    };
  });
}

/** Commune telle qu'on l'écrit : sans espace de trop ni canton recopié entre parenthèses (« Morrens (VD) » → « Morrens »). */
export function communeLue(commune: string | null): string | null {
  const c = (commune ?? "").replace(/\s+/g, " ").replace(/\s*\((VD|GE|FR|NE|VS|JU|BE)\)\s*$/i, "").trim();
  return c || null;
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
  /** Partie Nouveau de offresARendre : appels d'offres qui ferment d'ici après-demain, pas encore décidés (« à décider »). */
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
  /** Partie Gardé de offresARendre : offres déjà gardées à rendre d'ici après-demain. offresADecider + offresGardeesARendre = offresARendre. */
  offresGardeesARendre: number;
  /** Chantiers dont un client attend une réponse (message sur un devis), et le plus ancien de ces messages (instant ISO). */
  messagesClients: number;
  messagesClientsDepuis: string | null;
  /** Chantiers du jour à mettre de côté en bloc (groupes du Tri, hors du rail), et leurs groupes avec le délai le plus proche. */
  enBloc: number;
  groupes: { groupe: Groupe; n: number; prochaineEcheance: string | null }[];
  etapes: Record<Etape, number>;
  horsRail: Record<HorsRail, number>;
  /**
   * Lot 13 : Nouveau réparti par note (« 5 » à « 0 ») et les avis sans note (leur somme = etapes.nouveau) ; null si la base ne
   * les donne pas (lecture d'avant le lot 13 : l'écran ne les invente pas).
   */
  nouveauParNote: Record<NoteCle, number> | null;
  nouveauSansNote: number;
  /**
   * Les appels d'offres à décider (offresADecider) par note du tri (migration 20261116200000), et sans note ; null si la base
   * ne les donne pas. Avec une entreprise choisie : sa note.
   */
  offresADeciderParNote: Record<NoteCle, number> | null;
  offresADeciderSansNote: number;
  /** Se terminent dans les 7 jours ; arrivés à la collecte du matin (et leur répartition par note). */
  finProche: number;
  nouveauxDuMatin: number;
  nouveauxDuMatinParNote: Record<NoteCle, number> | null;
  /** Arrivés du matin pas encore notés (la somme avec nouveauxDuMatinParNote fait nouveauxDuMatin). */
  nouveauxDuMatinSansNote: number;
  /** Le filtre de note appliqué à la lecture (null : tout). */
  noteMin: number | null;
  /** Instant de la collecte complète du matin, ou null. */
  derniereCollecte: string | null;
};

export const NOTES = ["5", "4", "3", "2", "1", "0"] as const;
export type NoteCle = (typeof NOTES)[number];

function parNote(value: unknown, what: string): Record<NoteCle, number> | null {
  if (value === null || value === undefined) return null;
  const o = value as Record<string, unknown>;
  return Object.fromEntries(NOTES.map((n) => [n, entier(o[n], `${what}.${n}`)])) as Record<NoteCle, number>;
}

function entierOuZero(value: unknown, what: string): number {
  return value === null || value === undefined ? 0 : entier(value, what);
}

function entier(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw new Error(`chantiers_page : ${what} manquant`);
  return value;
}

function jourOuNul(value: unknown, what: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`chantiers_page : ${what} abîmé`);
  return value;
}

function instantOuNul(value: unknown, what: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) throw new Error(`chantiers_page : ${what} abîmé`);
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
    offresGardeesARendre: entier(o.offres_gardees_a_rendre, "offres_gardees_a_rendre"),
    messagesClients: entier(o.messages_clients, "messages_clients"),
    messagesClientsDepuis: instantOuNul(o.messages_clients_depuis, "messages_clients_depuis"),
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
    nouveauParNote: parNote(o.nouveau_par_note, "nouveau_par_note"),
    nouveauSansNote: entierOuZero(o.nouveau_sans_note, "nouveau_sans_note"),
    offresADeciderParNote: parNote(o.offres_a_decider_par_note, "offres_a_decider_par_note"),
    offresADeciderSansNote: entierOuZero(o.offres_a_decider_sans_note, "offres_a_decider_sans_note"),
    finProche: entierOuZero(o.fin_proche, "fin_proche"),
    nouveauxDuMatin: entierOuZero(o.nouveaux_du_matin, "nouveaux_du_matin"),
    nouveauxDuMatinParNote: parNote(o.nouveaux_du_matin_par_note, "nouveaux_du_matin_par_note"),
    nouveauxDuMatinSansNote: entierOuZero(o.nouveaux_du_matin_sans_note, "nouveaux_du_matin_sans_note"),
    noteMin: o.note_min === null || o.note_min === undefined ? null : entier(o.note_min, "note_min"),
    derniereCollecte: instantOuNul(o.derniere_collecte, "derniere_collecte"),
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
