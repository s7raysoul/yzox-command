import { jourMois, jourZurich } from "@/chantiers/aujourdhui";
import { addDays } from "@/documents/status";
import { todayZurich } from "@/lib/format";
import type { EtatCollecte } from "./nombres-du-matin";

// La collecte du matin telle que l'accueil la dit (module pur). La base dit l'état de ce matin (collecte_du_matin) : « pas
// encore » veut dire qu'aucune tâche du matin n'a tourné aujourd'hui, que l'heure ne soit pas venue ou que la collecte soit en
// panne (la tâche planifiée ne part plus). L'accueil les sépare ici, avec l'heure prévue et la dernière collecte réussie.

/**
 * La tâche du matin part chaque jour à 5 h UTC (netlify/functions/daily.mts : « 0 5 * * * », week-end compris), soit 6 h à
 * Zurich en hiver et 7 h en été. Une heure de marge : passé 6 h UTC sans aucune tâche du matin, ce n'est plus un retard.
 */
export const COLLECTE_PREVUE_UTC = "05:00";
export const MARGE_COLLECTE_MS = 60 * 60_000;

/** L'instant de la requête, lu une fois par la page (un composant serveur, rendu une fois) : la même heure pour toutes ses règles. */
export function instantDeLaRequete(): number {
  return Date.now();
}

/** L'état dit à l'accueil : celui de la base, plus « en_panne » (la collecte du matin n'a pas tourné alors qu'elle aurait dû). */
export type EtatVu = EtatCollecte | "en_panne";

/** L'instant après lequel la collecte de ce jour (à Zurich) aurait dû partir : 5 h UTC ce jour-là, plus la marge. */
export function collecteAttendueLe(jour: string): number {
  return Date.parse(`${jour}T${COLLECTE_PREVUE_UTC}:00Z`) + MARGE_COLLECTE_MS;
}

/**
 * La collecte du matin en panne : aucune tâche du matin aujourd'hui (« pas encore »), et l'heure prévue est passée ou la
 * dernière collecte réussie date d'avant hier (la panne d'hier ne se lit pas comme un retard ce matin non plus).
 */
export function collecteEnPanne(derniereReussie: string | null, maintenant: number): boolean {
  const jour = todayZurich(new Date(maintenant));
  const dernierJour = jourZurich(derniereReussie);
  if (dernierJour !== null && dernierJour < addDays(jour, -1)) return true;
  return maintenant >= collecteAttendueLe(jour);
}

/**
 * L'état à dire, d'après la base, l'interrupteur des Réglages et la dernière collecte réussie (celle du matin ou lancée à la
 * main). Interrupteur arrêté : « arretee » (la ligne « La collecte automatique est arrêtée » le dit), même sans tâche ce matin.
 * null : l'état n'a pas pu être lu.
 */
export function etatVuDeLaCollecte(
  etat: EtatCollecte | null,
  { active, derniereReussie, maintenant }: { active: boolean; derniereReussie: string | null; maintenant: number },
): EtatVu | null {
  if (etat === null) return null;
  if (!active && (etat === "pas_encore" || etat === "arretee")) return "arretee";
  if (etat === "pas_encore" && collecteEnPanne(derniereReussie, maintenant)) return "en_panne";
  return etat;
}

/**
 * La phrase d'une collecte en panne : depuis quand rien n'a été collecté, et où voir. Une collecte lancée à la main a réussi
 * aujourd'hui : seule la collecte automatique de ce matin manque.
 */
export function phraseCollecteEnPanne(derniereReussie: string | null, maintenant: number): string {
  const dernierJour = jourZurich(derniereReussie);
  if (dernierJour === todayZurich(new Date(maintenant))) return "La collecte automatique de ce matin n'a pas eu lieu : voyez Réglages.";
  const date = jourMois(dernierJour);
  return date ? `Aucune collecte depuis le ${date} : voyez Réglages.` : "Aucune collecte n'a encore eu lieu : voyez Réglages.";
}

/** La dernière collecte réussie : la plus récente de la collecte du matin (la base) et des collectes des sources (santé). */
export function derniereReussie(...instants: (string | null | undefined)[]): string | null {
  const lus = instants.filter((i): i is string => typeof i === "string" && Number.isFinite(Date.parse(i)));
  return lus.length ? lus.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a)) : null;
}

/**
 * La raison d'un échec de la collecte de ce matin, quand on l'a : l'erreur d'une collecte par source lancée aujourd'hui (la
 * première lue), courte. null sinon.
 */
export function raisonDeLEchec(runs: readonly { status: string; started_at: string | null; error: string | null }[], maintenant: number): string | null {
  const jour = todayZurich(new Date(maintenant));
  const r = runs.find((x) => x.status === "error" && x.error?.trim() && jourZurich(x.started_at) === jour);
  if (!r) return null;
  const texte = r.error!.replace(/\s+/g, " ").trim();
  return texte.length > 120 ? `${texte.slice(0, 119)}…` : texte;
}
