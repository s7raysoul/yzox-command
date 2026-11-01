import type { Material } from "@/brand/material";

// Plan du jour : les choses à faire classées par l'argent et l'échéance (accueil, pastilles, alerte du matin). Types partagés.

export type GesteKind =
  | "client"
  | "urgent"
  | "signe"
  | "relu"
  | "mise_en_route"
  | "tri"
  | "prets"
  | "suivi"
  | "relances"
  | "brouillons"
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
  "suivi",
  "relances",
  "brouillons",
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
  "drafts_with_recipient",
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
  "done_contacts_sent",
  "done_quotes_sent",
  "done_followups_sent",
] as const;

export type DayCountKey = (typeof DAY_COUNT_KEYS)[number];

/** Décomptes de day_counts, plus les pastilles : reste des 20 du Tri, « À valider », choses à faire (icône de l'application). */
export type DayCounts = Record<DayCountKey, number> & { toTriage: number; toValidate: number; gestures: number };

export type Stakes = {
  toSign: { amount: number; count: number };
  readWeek: { amount: number; count: number };
  /** month : le mois en cours, en minuscules (« novembre »). */
  wonMonth: { amount: number; count: number; month: string };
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
};

export type DayPlan = {
  today: string;
  gestures: Geste[];
  counts: DayCounts;
  stakes: Stakes;
  tri: TriProgress;
  lastWin: LastWin | null;
  companiesCount: number;
  collection: { stale: boolean; lastSuccessAt: string | null };
};
