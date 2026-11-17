import { formatCount } from "@/estimates/numbers";
import { formatChf } from "@/offers/outcomes";

// Statistiques (lot 7a) : ce que l'écran fait des lectures (module pur). Chaque nombre est tiré d'une seule lecture et de rien
// d'autre : les étapes de chantiers_chiffres, les affaires gagnées de won_wall, l'envoi et ses suites d'outcome_stats.

/** Une ligne d'outcome_stats (une dimension, une clé). */
export type LigneEnvoi = {
  dimension: string;
  key: string;
  prepared: number;
  sent: number;
  replies: number;
  quotes: number;
  won: number;
  lost: number;
  won_amount: number;
};

export type Totaux = { prepares: number; envoyes: number; reponses: number; gagnes: number; perdus: number };

const ZERO: Totaux = { prepares: 0, envoyes: 0, reponses: 0, gagnes: 0, perdus: 0 };

/**
 * Préparés, envoyés, réponses, gagnés, perdus. Toutes les entreprises : la somme par source (chaque envoi a une seule source,
 * un message commun n'y compte qu'une fois). Une entreprise : sa ligne « company » (chaque entreprise d'un message commun y est
 * comptée) ; sans ligne, elle n'a rien préparé sur la période (des zéros lus, pas devinés).
 */
export function totauxEnvoi(lignes: readonly LigneEnvoi[], entreprise: string | null): Totaux {
  const prises = entreprise ? lignes.filter((l) => l.dimension === "company" && l.key === entreprise) : lignes.filter((l) => l.dimension === "source");
  return prises.reduce(
    (t, l) => ({ prepares: t.prepares + l.prepared, envoyes: t.envoyes + l.sent, reponses: t.reponses + l.replies, gagnes: t.gagnes + l.won, perdus: t.perdus + l.lost }),
    ZERO,
  );
}

/** « 42 % », « — » quand il n'y a rien à rapporter. */
export function taux(n: number, sur: number): string {
  if (!sur) return "—";
  return `${Math.round((n / sur) * 100)} %`;
}

/** Une affaire gagnée (won_wall). */
/** href : la page de l'affaire dans la nouvelle interface (le devis, ou la lettre ou l'offre sous son chantier). */
export type Gain = { kind: "devis" | "envoi"; id: string; companyId: string; amount: number; signed: boolean; wonAt: string; title: string; href?: string };

/** Les gains de l'entreprise choisie (toutes : tous), les plus récents d'abord. */
export function gainsDe(gains: readonly Gain[], entreprise: string | null): Gain[] {
  return gains.filter((g) => !entreprise || g.companyId === entreprise).sort((a, b) => b.wonAt.localeCompare(a.wonAt) || b.id.localeCompare(a.id));
}

/** Le total hors taxes et le nombre d'affaires d'une liste de gains. */
export function totalGains(gains: readonly Gain[]): { nombre: number; montant: number } {
  return { nombre: gains.length, montant: gains.reduce((s, g) => s + g.amount, 0) };
}

/** « 4 affaires gagnées, CHF 48'200 hors taxes » ; « Rien encore cette année » ; « Rien en 2025 ». */
export function phraseGains(nombre: number, montant: number, annee: number, enCours: boolean): string {
  if (nombre === 0) return enCours ? "Rien encore cette année : vos signatures viendront ici." : `Aucune affaire gagnée en ${annee}.`;
  return `${formatCount(nombre)} ${nombre > 1 ? "affaires gagnées" : "affaire gagnée"}, ${formatChf(montant, { round: true })} hors taxes.`;
}

/**
 * Par entreprise : chaque entreprise active (et une inactive qui a gagné), son nombre d'affaires et son montant, la plus
 * grosse d'abord ; part : sa largeur de barre (0 à 1) par rapport à la plus grosse.
 */
export function parEntreprise(
  gains: readonly Gain[],
  entreprises: readonly { id: string; nom: string; active: boolean }[],
): { id: string; nom: string; nombre: number; montant: number; part: number }[] {
  const t = new Map<string, { nombre: number; montant: number }>();
  for (const g of gains) {
    const c = t.get(g.companyId) ?? { nombre: 0, montant: 0 };
    t.set(g.companyId, { nombre: c.nombre + 1, montant: c.montant + g.amount });
  }
  const lignes = entreprises
    .filter((e) => e.active || t.has(e.id))
    .map((e) => ({ id: e.id, nom: e.nom, ...(t.get(e.id) ?? { nombre: 0, montant: 0 }) }))
    .sort((a, b) => b.montant - a.montant || a.nom.localeCompare(b.nom, "fr"));
  const max = Math.max(0, ...lignes.map((l) => l.montant));
  return lignes.map((l) => ({ ...l, part: max > 0 ? l.montant / max : 0 }));
}

/** « 3 affaires, CHF 12'400 » ; « Rien encore » sans affaire. */
export function ligneEntreprise(nombre: number, montant: number): string {
  if (nombre === 0) return "Rien encore";
  return `${formatCount(nombre)} ${nombre > 1 ? "affaires" : "affaire"}, ${formatChf(montant, { round: true })}`;
}

export const PERIODES = [30, 90, 365] as const;
export type Periode = (typeof PERIODES)[number];
export const PERIODE_PAR_DEFAUT: Periode = 90;

export function nomPeriode(jours: Periode, long = false): string {
  if (jours === 365) return long ? "les 12 derniers mois" : "12 mois";
  return long ? `les ${jours} derniers jours` : `${jours} jours`;
}

/** L'adresse de la page : l'année et la période, sans les valeurs par défaut. */
export function adresseStats(annee: number, jours: Periode, anneeEnCours: number): string {
  const p = new URLSearchParams();
  if (annee !== anneeEnCours) p.set("annee", String(annee));
  if (jours !== PERIODE_PAR_DEFAUT) p.set("periode", String(jours));
  const q = p.toString();
  return q ? `/statistiques?${q}` : "/statistiques";
}

/**
 * Les années proposées : celle en cours, puis les passées qui ont au moins une affaire gagnée pour l'entreprise choisie (toutes :
 * n'importe laquelle), plus celle de la page (on voit toujours où l'on est). Les plus récentes d'abord.
 */
export function anneesProposees(entreprisesParAnnee: ReadonlyMap<number, readonly string[]>, entreprise: string | null, anneeEnCours: number, annee: number): number[] {
  const passees = [...entreprisesParAnnee.keys()]
    .filter((a) => a < anneeEnCours)
    .filter((a) => a === annee || (entreprisesParAnnee.get(a) ?? []).some((id) => !entreprise || id === entreprise))
    .sort((a, b) => b - a);
  return [anneeEnCours, ...passees];
}

/**
 * Le titre de la carte des affaires gagnées, qui dit sa période (la tuile « Gagnés en 90 jours » compte une autre période) :
 * « Gagné depuis le 1er janvier » pour l'année en cours, « Gagné en 2025 » pour une année passée.
 */
export function titreGains(annee: number, anneeEnCours: number): string {
  return annee === anneeEnCours ? `Gagné depuis le 1er janvier ${annee}` : `Gagné en ${annee}`;
}
