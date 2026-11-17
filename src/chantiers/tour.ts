import { ajouterJours, delaiCourt, ecartJours, finEnqueteCourte, jourDelaiOffre } from "./aujourdhui";
import type { LigneChantier } from "./rail";

// « Faire le tour » (lot 6, maquette D) : module pur. Les décisions les plus pressées du jour, une à la fois, douze au plus :
// le choix et l'ordre (l'échéance d'abord, puis la note), l'avancement (« 1 sur 12 », « Passer »), et ce que disent le bouton de
// l'accueil, la carte, la question et la fin. Aucune décision ici : les gestes sont ceux du module des décisions (useDecisions).
// Le bouton de l'accueil et l'écran du tour appellent choisirLeTour sur la même lecture (lireAujourdhui) : un seul nombre.

/** Douze décisions au plus (maquette D). */
export const TOUR_MAX = 12;
/** « Ferme bientôt » : l'échéance tombe dans les 7 jours (le seuil de « Se termine bientôt », fin_proche). */
export const TOUR_JOURS = 7;
/** Les Nouveau lus par l'accueil et par le tour (les mieux notés d'abord, l'ordre de la base) : voir formes.md. */
export const TOUR_LECTURE = 100;

export type SorteTour = "offre" | "chantier";
export type DecisionDuTour = { ligne: LigneChantier; sorte: SorteTour };

/** Un appel d'offres se décide par « préparer l'offre » ; une mise à l'enquête par « garder ». */
export function sorteDuTour(l: Pick<LigneChantier, "sorte" | "listes">): SorteTour {
  return l.sorte === "appel_offres" || l.listes.includes("offres_a_decider") ? "offre" : "chantier";
}

/** Le jour (Zurich) où la décision ne se prend plus : le jour du délai d'offre, ou le jour de fin d'enquête ; null sans date. */
function jourDeFermeture(l: Pick<LigneChantier, "sorte" | "delaiOffreJour" | "finEnquete">): string | null {
  return l.sorte === "appel_offres" ? jourDelaiOffre(l) : l.sorte === "enquete" ? l.finEnquete : null;
}

/** Ferme dans les 7 jours (aujourd'hui compris) ; un appel d'offres à décider presse toujours (il ferme d'ici après-demain). */
export function estPresse(l: Pick<LigneChantier, "sorte" | "delaiOffreJour" | "finEnquete" | "listes">, jour: string): boolean {
  if (l.listes.includes("offres_a_decider")) return true;
  const ecart = ecartJours(jour, jourDeFermeture(l));
  return ecart !== null && ecart >= 0 && ecart <= TOUR_JOURS;
}

/**
 * L'instant de l'échéance, pour ranger (ms) : l'heure limite de l'offre ; la fin de la journée de fin d'enquête (minuit à
 * Zurich, le lendemain : la même règle que la base) ; sans échéance, en dernier.
 */
export function echeanceDuTour(l: Pick<LigneChantier, "sorte" | "delaiOffre" | "finEnquete">): number {
  if (l.sorte === "appel_offres" && l.delaiOffre) {
    const t = Date.parse(l.delaiOffre);
    if (!Number.isNaN(t)) return t;
  }
  if (l.sorte === "enquete" && l.finEnquete) {
    // Minuit à Zurich le lendemain (heure d'hiver ; une heure d'écart en été ne change pas l'ordre des jours).
    const t = Date.parse(`${ajouterJours(l.finEnquete, 1)}T00:00:00+01:00`);
    if (!Number.isNaN(t)) return t;
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * Les décisions du tour : les lignes à trier ou à décider (listes a_trier, offres_a_decider) encore décidables pour l'entreprise
 * affichée (decidable : la règle des ✕ ✓, resteADecider), qui ferment dans les 7 jours ; l'échéance la plus proche d'abord,
 * puis la meilleure note (sans note en dernier), puis la clé ; douze au plus.
 */
export function choisirLeTour(
  lignes: readonly LigneChantier[],
  o: { jour: string; decidable: (l: LigneChantier) => boolean; max?: number },
): DecisionDuTour[] {
  const vues = new Set<string>();
  const candidates = lignes.filter((l) => {
    if (vues.has(l.cle)) return false;
    vues.add(l.cle);
    return (l.listes.includes("a_trier") || l.listes.includes("offres_a_decider")) && Boolean(l.projectId) && estPresse(l, o.jour) && o.decidable(l);
  });
  return candidates
    .sort((a, b) => echeanceDuTour(a) - echeanceDuTour(b) || (b.noteTri ?? -1) - (a.noteTri ?? -1) || a.cle.localeCompare(b.cle))
    .slice(0, o.max ?? TOUR_MAX)
    .map((ligne) => ({ ligne, sorte: sorteDuTour(ligne) }));
}

// ——— L'avancement ———

/** Le tour en cours : l'ordre figé au départ, la place, ce qui a été décidé ou passé. */
export type EtatTour = { cles: readonly string[]; position: number; decidees: readonly string[]; passees: readonly string[] };

export function debutTour(cles: readonly string[]): EtatTour {
  return { cles: [...cles], position: 0, decidees: [], passees: [] };
}

/** La décision montrée ; null : le tour est fini. */
export function courante(e: EtatTour): string | null {
  return e.cles[e.position] ?? null;
}

export function estFini(e: EtatTour): boolean {
  return e.position >= e.cles.length;
}

/** Un geste a été fait sur la décision montrée (garder, écarter, plus tard) : on passe à la suivante. Autre clé : rien. */
export function apresGeste(e: EtatTour, cle: string): EtatTour {
  if (courante(e) !== cle) return e;
  return { ...e, position: e.position + 1, decidees: [...e.decidees, cle] };
}

/** « Passer » : rien n'est écrit ; la décision reste dans sa liste et revient au prochain tour. */
export function passer(e: EtatTour, cle: string): EtatTour {
  if (courante(e) !== cle) return e;
  return { ...e, position: e.position + 1, passees: [...e.passees, cle] };
}

/** « 1 sur 12 » ; à la fin, « 12 sur 12 ». */
export function texteAvancement(e: EtatTour): string {
  const n = e.cles.length;
  return `${Math.min(e.position + 1, n)} sur ${n}`;
}

/** Les traits de la barre d'avancement : faits, celui en cours, à venir. */
export function traits(e: EtatTour): ("fait" | "courant" | "a_venir")[] {
  return e.cles.map((_, k) => (k < e.position ? "fait" : k === e.position ? "courant" : "a_venir"));
}

// ——— Les mots ———

/** Sous le bouton de l'accueil : « 12 décisions, la plus pressée d'abord » ; null : rien de pressé (pas de bouton). */
export function texteBoutonTour(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? "1 décision pressée" : `${n} décisions, la plus pressée d'abord`;
}

/** En tête de la carte : « Appel d'offres, GE », « Mise à l'enquête, NE ». */
export function sorteEnClair(l: Pick<LigneChantier, "sorte" | "canton">): string {
  const mot = l.sorte === "appel_offres" ? "Appel d'offres" : l.sorte === "enquete" ? "Mise à l'enquête" : "Chantier";
  return l.canton ? `${mot}, ${l.canton}` : mot;
}

/** L'échéance de la carte : « Demain 12 h », « Fin demain », « Fin ven. 20 nov. » ; presse : orangé (3 jours ou moins). */
export function echeanceCarte(l: Pick<LigneChantier, "sorte" | "delaiOffreJour" | "delaiOffreHeure" | "finEnquete">, jour: string): { texte: string; presse: boolean } | null {
  if (l.sorte === "appel_offres") {
    const texte = delaiCourt(l, jour);
    const ecart = ecartJours(jour, jourDelaiOffre(l));
    return texte ? { texte, presse: ecart !== null && ecart <= 3 } : null;
  }
  const fin = finEnqueteCourte(l, jour);
  return fin ? { texte: fin.texte.replace(/^Fin d'enquête /, "Fin "), presse: fin.presse } : null;
}

/**
 * La question (maquette D) : « On prépare l'offre ? » (« … pour Chauffage ? » avec une entreprise choisie) ; « On le garde pour
 * Chauffage et Charpente ? » avec les entreprises que « Garder » coche ; aucune : « On le garde ? » (le panneau demande pour qui).
 */
export function questionDuTour(sorte: SorteTour, o: { choisie: string | null; cochees: string }): string {
  if (sorte === "offre") return o.choisie ? `On prépare l'offre pour ${o.choisie} ?` : "On prépare l'offre ?";
  const pour = o.choisie ?? o.cochees;
  return pour ? `On le garde pour ${pour} ?` : "On le garde ?";
}

/** Les trois boutons : le oui, le non, puis « Plus tard » (un report possible) ou « Passer » (rien n'est écrit). */
export function boutonsDuTour(sorte: SorteTour, plusTardPossible: boolean): { oui: string; non: string; troisieme: { texte: string; geste: "plus_tard" | "passer" } } {
  if (sorte === "offre") return { oui: "Oui, préparer l'offre", non: "Pas pour nous", troisieme: { texte: "Passer", geste: "passer" } };
  return { oui: "Oui, le garder", non: "Non, écarter", troisieme: plusTardPossible ? { texte: "Plus tard", geste: "plus_tard" } : { texte: "Passer", geste: "passer" } };
}

const chantiers = (n: number) => `${n} chantier${n > 1 ? "s" : ""}`;

/**
 * La fin du tour : reste = le nombre de Nouveau (relu après les gestes : celui de la phrase du matin) ; passees = les décisions
 * passées. vide : le tour n'avait rien (ouvert sans rien de pressé).
 */
export function texteFin(o: { reste: number; passees: number; vide?: boolean }): { titre: string; texte: string; passees: string | null } {
  const texte =
    o.reste > 0
      ? `Il reste ${chantiers(o.reste)} à trier, sans urgence. ${o.reste > 1 ? "Ils attendent" : "Il attend"} dans la liste.`
      : "Tout est trié pour ce matin.";
  return {
    titre: o.vide ? "Rien de pressé aujourd'hui." : "Le plus pressé est fait.",
    texte,
    passees: o.passees > 0 ? (o.passees > 1 ? `Vous en avez passé ${o.passees} : elles reviendront au prochain tour.` : "Vous en avez passé 1 : elle reviendra au prochain tour.") : null,
  };
}
