import { delaiCourt, ecartJours, finEnqueteCourte, jourDelaiOffre } from "./aujourdhui";
import type { LigneChantier } from "./rail";

// « Faire le tour » (lot 6, maquette D) : module pur. Le choix et l'ordre des décisions sont ceux de la base (tour_du_jour,
// migration 20261117350000 : encore à décider selon la règle de Nouveau, l'échéance dans les 7 jours, l'échéance puis la note ;
// lu par lireTourDuJour) ; ici, l'avancement (« 1 sur 12 », « Passer ») et ce que disent le bouton de l'accueil, la carte, la
// question et la fin. Aucune décision ici : les gestes sont ceux du module des décisions (useDecisions).

export type SorteTour = "offre" | "chantier";
export type DecisionDuTour = { ligne: LigneChantier; sorte: SorteTour };

/** Un appel d'offres se décide par « préparer l'offre » ; une mise à l'enquête par « garder ». */
export function sorteDuTour(l: Pick<LigneChantier, "sorte" | "listes">): SorteTour {
  return l.sorte === "appel_offres" || l.listes.includes("offres_a_decider") ? "offre" : "chantier";
}

/** Les lignes rendues par la base, dans son ordre, avec la sorte de leur question. */
export function decisionsDuTour(lignes: readonly LigneChantier[]): DecisionDuTour[] {
  return lignes.map((ligne) => ({ ligne, sorte: sorteDuTour(ligne) }));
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
 * La question (maquette D) : « On prépare l'offre pour Charpente ? », « On le garde pour Chauffage et Charpente ? » : l'entreprise
 * choisie, sinon celles que le geste coche d'avance (notées 4 ou 5, les mieux notées d'abord, comme sur la carte) ; toutes les
 * entreprises du groupe cochées : « pour tout le groupe » (les mots du message après le geste). Aucune cochée : « On prépare
 * l'offre ? », « On le garde ? » (le panneau demande pour qui).
 */
export function questionDuTour(sorte: SorteTour, o: { choisie: string | null; cochees: string; toutLeGroupe?: boolean }): string {
  const pour = o.choisie ?? (o.toutLeGroupe && o.cochees ? "tout le groupe" : o.cochees);
  if (sorte === "offre") return pour ? `On prépare l'offre pour ${pour} ?` : "On prépare l'offre ?";
  return pour ? `On le garde pour ${pour} ?` : "On le garde ?";
}

/** Les trois boutons : le oui, le non, puis « Plus tard » (un report possible) ou « Passer » (rien n'est écrit). */
export function boutonsDuTour(sorte: SorteTour, plusTardPossible: boolean): { oui: string; non: string; troisieme: { texte: string; geste: "plus_tard" | "passer" } } {
  if (sorte === "offre") return { oui: "Oui, préparer l'offre", non: "Pas pour nous", troisieme: { texte: "Passer", geste: "passer" } };
  return { oui: "Oui, le garder", non: "Non, écarter", troisieme: plusTardPossible ? { texte: "Plus tard", geste: "plus_tard" } : { texte: "Passer", geste: "passer" } };
}

const chantiers = (n: number) => `${n} chantier${n > 1 ? "s" : ""}`;

const appelsDOffres = (n: number) => `${n} appel${n > 1 ? "s" : ""} d'offres`;

/**
 * La fin du tour, avec les nombres de la phrase du matin (relus après les gestes) : reste = les chantiers à trier (« 1248
 * nouveaux chantiers sont à trier ») ; offres = les appels d'offres à décider, que la phrase dit à part (ils ferment d'ici
 * après-demain : jamais « sans urgence ») ; passees = les décisions passées. vide : le tour n'avait rien (rien de pressé).
 */
export function texteFin(o: { reste: number; offres?: number; passees: number; vide?: boolean }): { titre: string; texte: string; passees: string | null } {
  const offres = o.offres ?? 0;
  const attendent = (n: number) => `${n > 1 ? "Ils attendent" : "Il attend"} dans la liste.`;
  const texte =
    offres > 0
      ? o.reste > 0
        ? `Il reste ${chantiers(o.reste)} à trier et ${appelsDOffres(offres)} à décider. ${attendent(2)}`
        : `Il reste ${appelsDOffres(offres)} à décider. ${attendent(offres)}`
      : o.reste > 0
        ? `Il reste ${chantiers(o.reste)} à trier, sans urgence. ${attendent(o.reste)}`
        : "Tout est trié pour ce matin.";
  return {
    titre: o.vide ? "Rien de pressé aujourd'hui." : "Le plus pressé est fait.",
    texte,
    passees: o.passees > 0 ? (o.passees > 1 ? `Vous en avez passé ${o.passees} : elles reviendront au prochain tour.` : "Vous en avez passé 1 : elle reviendra au prochain tour.") : null,
  };
}

/**
 * « Qui a déposé » sur la carte : l'adjudicateur d'un appel d'offres (la base le rendra dans les lignes du tour ; nom du champ à
 * confirmer : `adjudicateur` ici), sinon l'architecte, sinon le client ; null : rien n'est affiché.
 */
export function quiADepose(l: Pick<LigneChantier, "sorte" | "architecte" | "client"> & { adjudicateur?: string | null }): string | null {
  const adjudicateur = l.sorte === "appel_offres" ? l.adjudicateur?.trim() : null;
  return adjudicateur || l.architecte?.trim() || l.client?.trim() || null;
}
