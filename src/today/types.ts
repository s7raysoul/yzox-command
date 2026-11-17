import type { CompanyMark } from "@/brand/company-marks-from";
import type { Material } from "@/brand/material";
import type { CoupeLayer } from "@/quotes/coupe";

// Plan du jour : les choses à faire classées par l'argent et l'échéance (accueil, pastilles, alerte du matin). Types partagés.

export type GesteKind =
  | "client"
  | "urgent"
  | "signe"
  | "relu"
  | "mise_en_route"
  | "tri"
  | "prets"
  | "offre_gardee"
  | "suivi"
  | "relances"
  | "brouillons"
  | "questions"
  | "devis_pret"
  | "sans_suite"
  | "part_non_envoyee"
  | "documents";

/** Rang de chaque sorte de chose à faire, de la plus importante à la moins importante. */
export const GESTE_ORDER: GesteKind[] = [
  "client",
  "urgent",
  "signe",
  "relu",
  "mise_en_route",
  "tri",
  "prets",
  "offre_gardee",
  "suivi",
  "relances",
  "brouillons",
  "questions",
  "devis_pret",
  "sans_suite",
  "part_non_envoyee",
  "documents",
];

/** Bouton d'une chose à faire : lien de l'application, appel (tel:) ou e-mail (mailto:) qui ouvre la messagerie du patron. */
export type GesteAction = { label: string; href: string; kind?: "link" | "tel" | "mailto" };

export type Geste = {
  /** « client:devis:<id> », « tri », « brouillons »… */
  key: string;
  kind: GesteKind;
  /** Impératif, 70 caractères au plus. */
  title: string;
  /** Pour l'alerte : « 22 décisions de tri », « 2 lettres à poster ». */
  shortLabel: string;
  /** Une phrase. */
  detail: string | null;
  /** Montant affiché : toujours le HT dans l'application interne (décision 7g). */
  amount: { value: number; tax: "HT" | "TTC" } | null;
  /** Montant HT, pour le classement. */
  sortAmount: number;
  /**
   * Passé à <Deadline>. kind : « action » pour une prochaine action du suivi (passée, « En retard »), « fenetre » pour une fin
   * d'enquête ou un délai d'offre ; passe : libellé du passé de la fenêtre (« Enquête close », « Délai d'offre passé »).
   */
  due: { date: string; label: string; kind: "fenetre" | "action"; passe?: string } | null;
  late: boolean;
  eventAt: string | null;
  companies: { id: string; name: string; material: Material }[];
  primary: GesteAction;
  secondary: GesteAction | null;
  /** Affiche « Marquer comme répondu ». */
  handleQuoteId: string | null;
  /** Affiche « Ne pas l'envoyer » (devis prêt jamais envoyé). */
  dismissQuoteId: string | null;
  /**
   * Ton de la ligne (bande de « Ensuite », tonBande) : jour (aujourd'hui ou en retard), trous, bientot (de 1 à 7 jours),
   * verifier, gagne, sorti, neutre. Le rouge n'est que pour le jour et les trous (décision 3).
   */
  tone: "jour" | "trous" | "bientot" | "verifier" | "gagne" | "sorti" | "neutre";
  /** Sigle et n° du devis (« MS 2026-002 », sigleDevis) pour une chose à faire sur un devis, sinon null. */
  devisRef: string | null;
  /** Fiche du devis (avec ?depuis=accueil) quand devisRef est écrit : le sigle de « Maintenant » y mène. */
  devisHref: string | null;
  tri?: TriProgress;
};

export type TriDecision = "garder" | "ecarter" | "plus_tard";

/** Lot de cartes du Tri (décisions prises carte par carte) ; liasses : liasses à viser non vides, comptées à part. */
export type TriProgress = {
  target: number;
  done: number;
  extra: number;
  remaining: number;
  segments: TriDecision[];
  closingSoon: number;
  /** Jour de la semaine d'aujourd'hui + 2, en minuscules (« mardi »). */
  closingDay: string;
  missedYesterday: number;
  reserve: number;
  liasses: number;
};

/** Clés renvoyées par la fonction SQL day_counts, toutes entières : les 25 de v3.3 (leur sens est gardé), puis les 17 de v3.4. */
export const DAY_COUNT_KEYS = [
  "triage_due",
  "triage_reserve",
  "triage_closing_2d",
  "triage_reachable",
  "triage_decided_today",
  "triage_missed_yesterday",
  "ready_contacts",
  "letters_to_post",
  "drafts_sendable",
  "drafts_blocked",
  "followups_to_validate",
  "companies_active",
  "companies_incomplete",
  "documents_expiring",
  "g_client",
  "g_signe",
  "g_relu",
  "g_suivi",
  "g_sans_suite",
  "g_part_non_envoyee",
  "g_devis_pret",
  "g_offre_gardee",
  "done_contacts_sent",
  "done_quotes_sent",
  "done_followups_sent",
  "triage_en_liasse",
  "triage_liasses",
  "triage_liasse_autre_metier",
  "triage_liasse_installateur",
  "triage_liasse_sans_contact",
  "triage_decided_cards_today",
  "triage_closing_today",
  "drafts_letters_ready",
  "drafts_questions_ready",
  "drafts_holes",
  "drafts_with_holes",
  "profile_holes",
  "profile_holes_drafts",
  "companies_sheet_incomplete",
  "contacts_ready_clean",
  "contacts_holes",
  "contacts_with_holes",
] as const;

export type DayCountKey = (typeof DAY_COUNT_KEYS)[number];

/**
 * Les comptes du jour d'une portée : les clés entières de day_counts, et lettres_a_relancer (20261117530000) : les lignes de la
 * famille « à relancer » de « Vos lettres et offres », de la même portée. null : la lecture de la liste a manqué (la base rend
 * alors null, jamais 0) : nombre absent, rien n'est dit sur ce sujet (ni geste, ni pastille, ni « Ailleurs »).
 */
export type ComptesDuJour = Record<DayCountKey, number> & { lettres_a_relancer: number | null };

/**
 * Décomptes d'une portée : les 42 clés de day_counts, plus les pastilles : décisions du Tri (triageAViser : liasses à viser
 * et cartes du lot de 20), « À valider » (lettres prêtes, questions prêtes, relances, messages communs sans trou), choses à
 * faire (icône).
 */
export type DayCountsBase = ComptesDuJour & { toTriage: number; toValidate: number; gestures: number };

/**
 * Décomptes du jour : ceux du choix de l'appareil (entreprise, null : toutes) ; toutes : ceux de toutes les entreprises
 * quand une entreprise est choisie (null sinon, la portée est déjà toutes).
 */
export type DayCounts = DayCountsBase & { entreprise: string | null; toutes: DayCountsBase | null };

/** quoteId : le devis quand la case n'en compte qu'un (lien direct vers sa feuille du Suivi), sinon null. */
export type Stakes = {
  /** Devis que le client peut signer en ligne (envoyés par e-mail ou par un lien, encore valables). */
  toSign: { amount: number; count: number; quoteId: string | null };
  readWeek: { amount: number; count: number; quoteId: string | null };
  /** month : le mois en cours, en minuscules (« novembre »). */
  wonMonth: { amount: number; count: number; month: string };
  /** Devis remis en main propre qui attendent une réponse (sans lien : pas « à signer »). */
  handed: { count: number; quoteId: string | null };
};

export type LastWin = {
  kind: "devis" | "envoi";
  id: string;
  title: string;
  client: string | null;
  /** HT (décision 7g) : accepté pour un devis signé en ligne, sinon noté dans le suivi. */
  amount: { value: number; tax: "HT" | "TTC" };
  /** Devis signé en ligne (« Signé le … ») ; sinon noté gagné. */
  signed: boolean;
  at: string;
  company: { name: string; material: Material };
  lat: number | null;
  lon: number | null;
  place: string | null;
  /** Couches de la coupe d'un devis sans lieu (au moins 2 comptées), sinon null (envoi, devis d'une seule couche). */
  coupe: CoupeLayer[] | null;
};

export type DayPlan = {
  today: string;
  gestures: Geste[];
  counts: DayCounts;
  stakes: Stakes;
  tri: TriProgress;
  lastWin: LastWin | null;
  companiesCount: number;
  /** Sceaux de toutes les entreprises (lettres avec voisines), tirés de la lecture des entreprises du plan. */
  marks: Map<string, CompanyMark>;
  collection: { stale: boolean; lastSuccessAt: string | null };
  /** Entreprise du plan, null : toutes. */
  entreprise: string | null;
  /** Ce qui attend les autres entreprises (ailleursDe, clé par clé) ; null sans entreprise. */
  ailleurs: { choses: number; clients: number } | null;
};
