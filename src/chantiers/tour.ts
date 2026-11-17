import { delaiCourt, ecartJours, finEnqueteCourte, jourDelaiOffre } from "./aujourdhui";
import type { QualiteDeposant } from "./lecture-tour";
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
 * après-demain : jamais « sans urgence ») ; decidees, passees = ce que le tour a fait ; vide : le tour n'avait rien (rien de
 * pressé). reussi : le rond vert coché (seulement quand au moins une décision a été prise, ou que rien ne pressait).
 */
export function texteFin(o: { reste: number; offres?: number; decidees?: number; passees: number; vide?: boolean }): {
  titre: string;
  texte: string;
  passees: string | null;
  reussi: boolean;
} {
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
  const passees =
    o.passees > 0 ? (o.passees > 1 ? `Vous en avez passé ${o.passees} : elles reviendront au prochain tour.` : "Vous en avez passé 1 : elle reviendra au prochain tour.") : null;
  if (o.vide) return { titre: "Rien de pressé aujourd'hui.", texte, passees, reussi: true };
  // Tout passé, rien décidé : pas de rond coché, et ce qui reviendra.
  if (o.decidees === 0 && o.passees > 0) {
    return {
      titre: "Rien n'a été décidé.",
      texte: o.passees > 1 ? `Les ${o.passees} décisions reviendront au prochain tour.` : "La décision reviendra au prochain tour.",
      passees: null,
      reussi: false,
    };
  }
  // Une partie décidée, une partie passée : le compte juste.
  if (o.decidees !== undefined && o.decidees > 0 && o.passees > 0) {
    const total = o.decidees + o.passees;
    return { titre: `${o.decidees} décision${o.decidees > 1 ? "s" : ""} prise${o.decidees > 1 ? "s" : ""} sur ${total}.`, texte, passees, reussi: true };
  }
  return { titre: "Le plus pressé est fait.", texte, passees, reussi: true };
}

const QUALITE_EN_MOTS: Record<QualiteDeposant, string> = { adjudicateur: "Adjudicateur", maitre_ouvrage: "Maître d'ouvrage", requerant: "Requérant" };

/**
 * « Qui a déposé » sur la carte, tel que l'avis le dit (deposant, deposant_qualite, rendus par la base ; absents d'une base sans
 * la migration 20261117420000) : « Adjudicateur : Commune de … », « Maître d'ouvrage : … », « Requérant : … ». Sans déposant,
 * l'architecte (« Architecte : … ») ; sinon rien (Genève et Vaud ne donnent pas le déposant d'une mise à l'enquête).
 */
export function deposantEnClair(l: { deposant?: string | null; deposantQualite?: QualiteDeposant | null; architecte?: string | null }): string | null {
  const deposant = l.deposant?.trim();
  if (deposant) return l.deposantQualite ? `${QUALITE_EN_MOTS[l.deposantQualite]} : ${deposant}` : deposant;
  const architecte = l.architecte?.trim();
  return architecte ? `Architecte : ${architecte}` : null;
}

/**
 * La carte montrée est-elle faite ? Sa décision est écrite (la réponse du serveur est arrivée), ou elle a été prise ailleurs
 * entre-temps (plus à décider dans la lecture relue) — seulement si cette relecture a réussi : une relecture manquée ne fait
 * jamais sauter de carte (relecture du lot 6).
 */
export function carteFaite(o: { ecrite: boolean; enCours: boolean; relue: boolean; encoreADecider: boolean }): boolean {
  if (o.ecrite) return !o.enCours;
  return o.relue && !o.encoreADecider;
}

// ——— Les appuis ———

/**
 * Après un changement de carte, les appuis sur les réponses sont ignorés un instant (relecture du lot 6) : un second appui
 * sur « Oui » pendant l'enregistrement tombait sur la carte suivante, au même endroit, et la décidait sans qu'elle ait été lue.
 */
export const PAUSE_ENTRE_CARTES_MS = 600;

export function appuiPermisDansLeTour(carteDepuis: number, maintenant: number): boolean {
  return maintenant - carteDepuis >= PAUSE_ENTRE_CARTES_MS;
}

/** Le bouton du geste qui s'enregistre dit « Enregistrement… » (garde : le oui ; ecarte : le non ; plus_tard : le troisième). */
export function boutonEnCours(decision: "garde" | "ecarte" | "plus_tard" | null | undefined): "oui" | "non" | "troisieme" | null {
  return decision === "garde" ? "oui" : decision === "ecarte" ? "non" : decision === "plus_tard" ? "troisieme" : null;
}
