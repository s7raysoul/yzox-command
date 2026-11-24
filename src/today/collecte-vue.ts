import { jourMois, jourZurich } from "@/chantiers/aujourdhui";
import { addDays } from "@/documents/status";
import { todayZurich } from "@/lib/format";
import { SOURCES } from "@/lib/referentiels";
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

/**
 * L'état dit à l'accueil : celui de la base, plus « en_panne » (la collecte du matin n'a pas tourné alors qu'elle aurait dû) et
 * « reprend_demain » (l'interrupteur remis en marche après l'heure prévue de ce matin : rien n'est en panne).
 */
export type EtatVu = EtatCollecte | "en_panne" | "reprend_demain";

/** L'instant après lequel la collecte de ce jour (à Zurich) aurait dû partir : 5 h UTC ce jour-là, plus la marge. */
export function collecteAttendueLe(jour: string): number {
  return Date.parse(`${jour}T${COLLECTE_PREVUE_UTC}:00Z`) + MARGE_COLLECTE_MS;
}

/** Le premier départ de la tâche du matin après cet instant (5 h UTC le jour même s'il n'est pas passé, sinon le lendemain). */
export function premierMatinApres(instant: number): number {
  const jourUtc = new Date(instant).toISOString().slice(0, 10);
  const ce = Date.parse(`${jourUtc}T${COLLECTE_PREVUE_UTC}:00Z`);
  return instant < ce ? ce : Date.parse(`${addDays(jourUtc, 1)}T${COLLECTE_PREVUE_UTC}:00Z`);
}

/**
 * La collecte du matin en panne : aucune tâche du matin aujourd'hui (« pas encore »), et l'heure prévue est passée ou la
 * dernière collecte réussie date d'avant hier (la panne d'hier ne se lit pas comme un retard ce matin non plus). Interrupteur
 * remis en marche (remiseEnMarcheLe : sa date de changement, quand il est en marche) : aucune collecte n'était attendue avant le
 * premier matin qui suit, plus la marge.
 */
export function collecteEnPanne(derniereReussie: string | null, maintenant: number, remiseEnMarcheLe: string | null = null): boolean {
  const remise = remiseEnMarcheLe ? Date.parse(remiseEnMarcheLe) : Number.NaN;
  if (Number.isFinite(remise) && maintenant < premierMatinApres(remise) + MARGE_COLLECTE_MS) return false;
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
  {
    active,
    derniereReussie,
    maintenant,
    changeeLe = null,
  }: { active: boolean; derniereReussie: string | null; maintenant: number; /** Le dernier changement de l'interrupteur. */ changeeLe?: string | null },
): EtatVu | null {
  if (etat === null) return null;
  if (!active && (etat === "pas_encore" || etat === "arretee")) return "arretee";
  if (etat !== "pas_encore") return etat;
  const remise = active ? changeeLe : null;
  if (collecteEnPanne(derniereReussie, maintenant, remise)) return "en_panne";
  // Remise en marche après l'heure prévue de ce matin : la prochaine collecte du matin est demain.
  const t = remise ? Date.parse(remise) : Number.NaN;
  if (Number.isFinite(t) && todayZurich(new Date(premierMatinApres(t))) > todayZurich(new Date(maintenant))) return "reprend_demain";
  return "pas_encore";
}

/** L'interrupteur remis en marche après l'heure prévue de ce matin : rien n'est en panne, et le geste pour ne pas attendre. */
export const COLLECTE_REPREND_DEMAIN = "La collecte a été remise en marche : elle reprendra demain matin. Pour la lancer dès maintenant : Réglages, « Lancer la collecte ».";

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

/**
 * La même panne, dite par le récapitulatif du matin (accord du patron du 18.11.2026) : depuis quand rien n'a été collecté, et
 * qu'il faut voir l'écran Réglages. Une collecte lancée à la main aujourd'hui, ou aucune collecte encore : les mots de l'accueil
 * (phraseCollecteEnPanne).
 */
export function phrasePanneDuRecap(derniereReussie: string | null, maintenant: number): string {
  const dernierJour = jourZurich(derniereReussie);
  const date = dernierJour === todayZurich(new Date(maintenant)) ? null : jourMois(dernierJour);
  return date ? `Aucune collecte depuis le ${date} : la collecte automatique n'a pas tourné ce matin. Voyez l'écran Réglages.` : phraseCollecteEnPanne(derniereReussie, maintenant);
}

/** La dernière collecte réussie : la plus récente de la collecte du matin (la base) et des collectes des sources (santé). */
export function derniereReussie(...instants: (string | null | undefined)[]): string | null {
  const lus = instants.filter((i): i is string => typeof i === "string" && Number.isFinite(Date.parse(i)));
  return lus.length ? lus.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a)) : null;
}

/**
 * Les sources dont le passage d'aujourd'hui est partiel (sourcesPartiellesDuJour, src/collectors/health.ts), dites par
 * l'accueil et le récapitulatif sous une collecte faite : « Collecte partielle pour Vaud : la suite sera reprise à la prochaine
 * collecte. » Jamais « en échec » (les avis lus sont enregistrés), jamais rien (ce n'est pas « tout va bien »). null : aucune.
 */
export function phraseCollectePartielle(codes: readonly string[]): string | null {
  const ordre = SOURCES.map((s) => s.code as string);
  const noms = [...new Set(codes)]
    .sort((a, b) => (ordre.indexOf(a) + 1 || 99) - (ordre.indexOf(b) + 1 || 99))
    .map((c) => SOURCES.find((s) => s.code === c)?.label ?? c);
  if (noms.length === 0) return null;
  const qui = noms.length === 1 ? noms[0] : `${noms.slice(0, -1).join(", ")} et ${noms[noms.length - 1]}`;
  return `Collecte partielle pour ${qui} : la suite sera reprise à la prochaine collecte.`;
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
