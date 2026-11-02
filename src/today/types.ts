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
  /** Pour l'alerte : « 20 chantiers à trier », « 2 lettres à poster ». */
  shortLabel: string;
  /** Une phrase. */
  detail: string | null;
  /** Montant affiché. */
  amount: { value: number; tax: "HT" | "TTC" } | null;
  /** Montant HT, pour le classement. */
  sortAmount: number;
  /** Passé à <Deadline>. */
  due: { date: string; label: string } | null;
  late: boolean;
  eventAt: string | null;
  companies: { id: string; name: string; material: Material }[];
  primary: GesteAction;
  secondary: GesteAction | null;
  /** Affiche « Marquer comme répondu ». */
  handleQuoteId: string | null;
  /** Affiche « Ne pas l'envoyer » (devis prêt jamais envoyé). */
  dismissQuoteId: string | null;
  tone: "signal" | "success" | "warning" | "danger" | "neutral";
  tri?: TriProgress;
};

export type TriDecision = "garder" | "ecarter" | "plus_tard";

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
};

/** Clés renvoyées par la fonction SQL day_counts, toutes entières. */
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
] as const;

export type DayCountKey = (typeof DAY_COUNT_KEYS)[number];

/** Décomptes de day_counts, plus les pastilles : reste des 20 du Tri, « À valider », choses à faire (icône de l'application). */
export type DayCounts = Record<DayCountKey, number> & { toTriage: number; toValidate: number; gestures: number };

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
  amount: { value: number; tax: "HT" | "TTC" };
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
};
