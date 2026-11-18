import type { CompanyMark } from "@/brand/company-marks-from";
import type { Material } from "@/brand/material";

// Plan du jour : les choses à faire classées par l'argent et l'échéance (accueil, pastilles, alerte du matin). Types partagés.

export type GesteKind =
  | "client"
  | "urgent"
  | "signe"
  | "relu"
  | "mise_en_route"
  | "prets"
  | "offre_gardee"
  | "suivi"
  | "relances"
  | "brouillons"
  | "questions"
  | "devis_pret"
  | "sans_suite"
  | "rappel_devis"
  | "part_non_envoyee"
  | "documents";

/** Rang de chaque sorte de chose à faire, de la plus importante à la moins importante. */
export const GESTE_ORDER: GesteKind[] = [
  "client",
  "urgent",
  "signe",
  "relu",
  "mise_en_route",
  "prets",
  "offre_gardee",
  "suivi",
  "relances",
  "brouillons",
  "questions",
  "devis_pret",
  "sans_suite",
  "rappel_devis",
  "part_non_envoyee",
  "documents",
];

/** Bouton d'une chose à faire : lien de l'application, appel (tel:) ou e-mail (mailto:) qui ouvre la messagerie du patron. */
export type GesteAction = { label: string; href: string; kind?: "link" | "tel" | "mailto" };

export type Geste = {
  /** « client:devis:<id> », « relances », « brouillons »… */
  key: string;
  kind: GesteKind;
  /** Impératif, 70 caractères au plus. */
  title: string;
  /** Pour l'alerte : « 3 lettres prêtes », « 2 lettres à poster ». */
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
};

/**
 * Clés entières rendues par la fonction SQL day_counts (20261117556000, allégée : seulement ce que l'application lit) : les
 * choses à faire une par une (g_*), comptées par la pastille ; les lettres et questions prêtes, les documents qui expirent, les
 * messages communs prêts (et lettres à poster), la feuille des entreprises. lettres_a_relancer, nullable, est à part (ComptesDuJour).
 */
export const DAY_COUNT_KEYS = [
  "g_client",
  "g_signe",
  "g_relu",
  "g_suivi",
  "g_sans_suite",
  "g_part_non_envoyee",
  "g_devis_pret",
  "g_offre_gardee",
  // 20261117550000 : le rappel unique d'un devis, un mois après « Ne pas relancer ».
  "g_rappel_devis",
  "drafts_letters_ready",
  "drafts_questions_ready",
  "documents_expiring",
  "contacts_ready_clean",
  "companies_sheet_incomplete",
  "ready_contacts",
  "letters_to_post",
] as const;

export type DayCountKey = (typeof DAY_COUNT_KEYS)[number];

/**
 * Les comptes du jour d'une portée : les clés entières de day_counts, et lettres_a_relancer (20261117530000) : les lignes de la
 * famille « à relancer » de « Vos lettres et offres », de la même portée. null : la lecture de la liste a manqué (la base rend
 * alors null, jamais 0) : nombre absent, rien n'est dit sur ce sujet (ni geste, ni pastille, ni « Ailleurs »).
 */
export type ComptesDuJour = Record<DayCountKey, number> & { lettres_a_relancer: number | null };

/**
 * Décomptes du jour : ceux du choix de l'appareil (entreprise, null : toutes) ; toutes : ceux de toutes les entreprises
 * quand une entreprise est choisie (null sinon, la portée est déjà toutes).
 */
export type DayCounts = ComptesDuJour & { entreprise: string | null; toutes: ComptesDuJour | null };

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

export type DayPlan = {
  today: string;
  gestures: Geste[];
  counts: DayCounts;
  stakes: Stakes;
  companiesCount: number;
  /** Sceaux de toutes les entreprises (lettres avec voisines), tirés de la lecture des entreprises du plan. */
  marks: Map<string, CompanyMark>;
  collection: { stale: boolean; lastSuccessAt: string | null };
  /** Entreprise du plan, null : toutes. */
  entreprise: string | null;
  /** Ce qui attend les autres entreprises (ailleursDe, clé par clé) ; null sans entreprise. */
  ailleurs: { choses: number; clients: number } | null;
};
