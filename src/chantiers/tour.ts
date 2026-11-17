import { delaiCourt, ecartJours, finEnqueteCourte, jourDelaiOffre } from "./aujourdhui";
import type { QualiteDeposant } from "./lecture-tour";
import type { LigneChantier } from "./rail";

// « Faire le tour » (lot 6, maquette D) : module pur. Le choix et l'ordre des décisions sont ceux de la base (tour_du_jour,
// migration 20261117350000 : encore à décider selon la règle de Nouveau, l'échéance d'ici après-demain (FENETRE_DU_TOUR), le jour
// d'échéance, puis la note ;
// lu par lireTourDuJour) ; ici, l'avancement (« 1 sur 12 », « Passer ») et ce que disent le bouton de l'accueil, la carte, la
// question et la fin. Aucune décision ici : les gestes sont ceux du module des décisions (useDecisions).

/**
 * La fenêtre du tour (décision du patron, 17.11.2026) : ce qui ferme **d'ici après-demain** (2 jours). Avec 7 jours, 142 bons
 * chantiers pressaient et le tour ne finissait jamais. La même valeur pour la lecture (tour_du_jour), la suite, le nombre de
 * l'accueil et le geste d'écart groupé (tri_ecarter_mal_notes) : sinon l'empreinte de la carte groupée ne correspond plus.
 * « Se termine bientôt » dans les listes garde ses 7 jours (un autre sujet).
 */
export const FENETRE_DU_TOUR = 2;

/**
 * La clé de l'écran du tour : le jour (celui de la base, sinon de Zurich) et l'entreprise choisie. Elle ne change jamais parce
 * qu'une relecture a manqué : l'écran n'est remonté qu'au changement de jour ou d'entreprise (relecteur, lot 6).
 */
export function cleEcranTour(jour: string, choix: string | null): string {
  return `${jour}:${choix ?? "toutes"}`;
}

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

/** Douze cartes au plus par tour. */
export const CARTES_PAR_TOUR = 12;

/**
 * Le tour à montrer : les lignes de la base, dans son ordre, sans celles passées aujourd'hui sur cet appareil (elles reviennent
 * au tour du lendemain, ou par « Revoir les chantiers passés ») ; douze au plus. « Quitter » puis revenir reprend donc où l'on
 * s'était arrêté (les décidées ont quitté la lecture, les passées sont écartées ici).
 */
export function composerTour(lignes: readonly LigneChantier[], passesDuJour: ReadonlySet<string>, max = CARTES_PAR_TOUR): DecisionDuTour[] {
  return decisionsDuTour(lignes.filter((l) => !passesDuJour.has(l.cle)).slice(0, max));
}

/**
 * Ce qui presse encore et que l'on peut montrer au tour suivant : le total de la base (encore à décider), moins ce qui a été
 * passé aujourd'hui et que la base compte encore (encore : les clés qu'elle rend).
 */
export function pressesAMontrer(o: { total: number; encore: readonly string[]; passesDuJour: ReadonlySet<string> }): number {
  return Math.max(0, o.total - o.encore.filter((c) => o.passesDuJour.has(c)).length);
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

/**
 * Ce que le tour a vraiment fait, au moment de la fin : une décision annulée depuis (« Annuler » du message) ne compte plus
 * comme prise ; elle compte comme passée (elle revient). annulees : les clés dont la décision a été entièrement défaite.
 */
export function bilanDuTour(e: EtatTour, annulees: ReadonlySet<string>): { decidees: number; passees: number; clesPassees: string[] } {
  const decidees = e.decidees.filter((c) => !annulees.has(c));
  const clesPassees = [...e.passees, ...e.decidees.filter((c) => annulees.has(c))];
  return { decidees: decidees.length, passees: clesPassees.length, clesPassees };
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

/**
 * Sous le bouton de l'accueil : « 12 chantiers à décider, le plus pressé d'abord » (les bons, douze au plus ; la carte groupée
 * vient en plus et n'est pas comptée). Aucun bon mais des mal notés : le tour existe quand même, avec la seule carte groupée
 * (« 53 chantiers mal notés à écarter »). Ni l'un ni l'autre : null (pas de bouton).
 */
export function texteBoutonTour(n: number | { bons: number; malNotes: number }): string | null {
  const { bons, malNotes } = typeof n === "number" ? { bons: n, malNotes: 0 } : n;
  if (bons > 0) return bons === 1 ? "1 chantier à décider" : `${Math.min(bons, CARTES_PAR_TOUR)} chantiers à décider, le plus pressé d'abord`;
  if (malNotes > 0) return malNotes === 1 ? "1 chantier mal noté à écarter" : `${malNotes} chantiers mal notés à écarter`;
  return null;
}

/** En tête de la carte : « Appel d'offres, GE », « Mise à l'enquête, NE ». */
export function sorteEnClair(l: Pick<LigneChantier, "sorte" | "canton">): string {
  const mot = l.sorte === "appel_offres" ? "Appel d'offres" : l.sorte === "enquete" ? "Mise à l'enquête" : "Chantier";
  return l.canton ? `${mot}, ${l.canton}` : mot;
}

const minusculeDevant = (t: string) => `${t.charAt(0).toLowerCase()}${t.slice(1)}`;

/**
 * L'échéance de la carte, qui dit de quoi c'est la fin : « Offre à rendre demain 12 h », « L'enquête finit après-demain » ;
 * presse : orangé (3 jours ou moins). null sans date (un appel d'offres sans délai connu ne dit rien de faux).
 */
export function echeanceCarte(l: Pick<LigneChantier, "sorte" | "delaiOffreJour" | "delaiOffreHeure" | "finEnquete">, jour: string): { texte: string; presse: boolean } | null {
  if (l.sorte === "appel_offres") {
    const texte = delaiCourt(l, jour);
    const ecart = ecartJours(jour, jourDelaiOffre(l));
    return texte ? { texte: `Offre à rendre ${minusculeDevant(texte)}`, presse: ecart !== null && ecart <= 3 } : null;
  }
  const fin = finEnqueteCourte(l, jour);
  return fin ? { texte: fin.texte.replace(/^Fin d'enquête /, "L'enquête finit "), presse: fin.presse } : null;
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

/**
 * Les trois boutons de chaque carte (décision du patron, 17.11.2026) : Oui, Non, Passer (qui n'écrit rien) ; « Revoir à une
 * date » (l'ancien « Plus tard ») en lien discret sous les boutons, seulement quand une date de report existe.
 */
export function boutonsDuTour(sorte: SorteTour, plusTardPossible: boolean): { oui: string; non: string; passer: string; revoir: string | null } {
  const revoir = plusTardPossible ? "Revoir à une date" : null;
  if (sorte === "offre") return { oui: "Oui, préparer l'offre", non: "Pas pour nous", passer: "Passer", revoir };
  return { oui: "Oui, le garder", non: "Non, écarter", passer: "Passer", revoir };
}

const chantiers = (n: number) => `${n} chantier${n > 1 ? "s" : ""}`;

const appelsDOffres = (n: number) => `${n} appel${n > 1 ? "s" : ""} d'offres`;

/**
 * La fin du tour. decidees, passees : le bilan juste (bilanDuTour : une décision annulée compte comme passée). presses : ce qui
 * presse encore selon la base (relu) ; aMontrer : ce qui peut faire le tour suivant (sans les passées du jour). reste, offres :
 * les nombres de la phrase du matin, dits quand plus rien ne presse. vide : le tour n'avait rien. « Le plus pressé est fait »
 * seulement quand il ne reste rien de pressé ; sinon « Il en reste 14 qui pressent », et « Continuer : les 12 suivantes ».
 */
export function texteFin(o: {
  reste: number;
  offres?: number;
  decidees?: number;
  passees: number;
  presses?: number;
  aMontrer?: number;
  vide?: boolean;
  /** Les mal notés laissés dans la liste (« Les laisser dans la liste »), dits à la fin. */
  malNotesLaisses?: number;
  /** Les mal notés écartés d'un coup (la carte groupée) : comptés comme décidés. */
  malNotesEcartes?: number;
}): { titre: string; texte: string; passees: string | null; reussi: boolean; continuer: string | null } {
  const offres = o.offres ?? 0;
  const presses = o.presses ?? 0;
  const aMontrer = o.aMontrer ?? 0;
  const attendent = (n: number) => `${n > 1 ? "Ils attendent" : "Il attend"} dans la liste.`;
  const dansLaListe =
    offres > 0
      ? o.reste > 0
        ? `Il reste ${chantiers(o.reste)} à trier et ${appelsDOffres(offres)} à décider. ${attendent(2)}`
        : `Il reste ${appelsDOffres(offres)} à décider. ${attendent(offres)}`
      : o.reste > 0
        ? `Il reste ${chantiers(o.reste)} à trier, sans urgence. ${attendent(o.reste)}`
        : "Tout est trié pour ce matin.";
  const passees = o.passees > 0 ? `${chantiers(o.passees)} ${o.passees > 1 ? "passés : ils reviendront" : "passé : il reviendra"} au tour de demain.` : null;
  const continuer = aMontrer > 0 ? (aMontrer > 1 ? `Continuer : les ${Math.min(aMontrer, CARTES_PAR_TOUR)} suivantes` : "Continuer : la suivante") : null;
  const laisses = o.malNotesLaisses ?? 0;
  const ecartes = o.malNotesEcartes ?? 0;
  const malNotes = laisses > 0 ? ` ${laisses > 1 ? `${laisses} chantiers notés 2 sur 5 ou moins restent` : "1 chantier noté 2 sur 5 ou moins reste"} dans la liste.` : "";
  // L'écart groupé se dit à part : « 53 décisions prises sur 65 » mêlait les cartes du tour et la carte groupée.
  const ecartesEnMots = ecartes > 1 ? `${ecartes} chantiers notés 2 sur 5 ou moins écartés` : "1 chantier noté 2 sur 5 ou moins écarté";
  const texte = (presses > 0 ? `Il en reste ${presses} qui ${presses > 1 ? "pressent" : "presse"}.${aMontrer === 0 ? " Vous les avez passés aujourd'hui." : ""}` : dansLaListe) + malNotes;
  if (o.vide) return { titre: "Rien de pressé aujourd'hui.", texte: dansLaListe, passees: null, reussi: true, continuer: null };
  const decidees = o.decidees ?? 0;
  if (decidees === 0 && ecartes === 0 && o.passees > 0) return { titre: "Rien n'a été décidé.", texte, passees, reussi: false, continuer };
  if (presses === 0) return { titre: "Le plus pressé est fait.", texte: ecartes > 0 ? `${ecartesEnMots}. ${texte}` : texte, passees, reussi: true, continuer: null };
  if (decidees === 0 && ecartes > 0) return { titre: `${ecartesEnMots.charAt(0).toUpperCase()}${ecartesEnMots.slice(1)}.`, texte, passees, reussi: true, continuer };
  const titre = o.passees > 0 ? `${decidees} ${decidees > 1 ? "décisions prises" : "décision prise"} sur ${decidees + o.passees}.` : `${decidees} ${decidees > 1 ? "décisions prises" : "décision prise"}.`;
  return { titre, texte: ecartes > 0 ? `${ecartesEnMots}. ${texte}` : texte, passees, reussi: true, continuer };
}

// ——— La carte groupée des mal notés (décision du patron, 17.11.2026) ———

/**
 * Les chantiers pressés notés 2 ou moins pour toutes les entreprises du choix qui les ont à trier (la base : tour_du_jour,
 * mal_notes, migration 20261117470000) : une seule carte, en fin de tour. total : le nombre vrai ; lignes : les premières
 * (cinquante) ; empreinte : ce que « Oui, les écarter » renvoie à la base (la carte lue, exactement).
 */
export type MalNotes = { total: number; lignes: readonly LigneChantier[]; empreinte?: string };

/** La note sous laquelle un chantier pressé passe dans la carte groupée (la règle de la base : 2 ou moins). */
export const NOTE_MAL_NOTES = 2;

/** Au-delà, « Oui, les écarter » se fait en deux temps (le premier appui demande de confirmer le nombre). */
export const ECART_GROUPE_EN_DEUX_TEMPS = 20;

/** Après les cartes : la carte groupée (s'il y en a, que l'on peut écarter, et pas encore vue), sinon la fin. */
export function etapeApresCartes(o: { malNotes: MalNotes | null; ecartPossible: boolean; groupeVu: boolean }): "groupe" | "fin" {
  return o.malNotes && o.malNotes.total > 0 && o.ecartPossible && !o.groupeVu ? "groupe" : "fin";
}

/**
 * Les mots de la carte groupée, qui dit exactement ce qu'elle va faire : le nombre en gros, la raison et pour qui (« pour
 * Chauffage », « pour toutes vos entreprises »), la question, les boutons (deux temps au-delà de vingt), la liste dépliable
 * (« et 97 autres » au-delà des lignes lues).
 */
export function texteGroupe(n: number, o: { pour: string; montrees: number }): {
  nombre: string;
  detail: string;
  question: string;
  oui: string;
  confirmer: string | null;
  non: string;
  liste: string;
  masquer: string;
  autres: string | null;
} {
  const un = n === 1;
  return {
    nombre: String(n),
    detail: `${un ? "chantier pressé noté" : "chantiers pressés notés"} ${NOTE_MAL_NOTES} sur 5 ou moins, pour ${o.pour}`,
    question: un ? "L'écarter ?" : "Les écarter tous ?",
    oui: un ? "Oui, l'écarter" : "Oui, les écarter",
    confirmer: n > ECART_GROUPE_EN_DEUX_TEMPS ? `Confirmer : écarter les ${n}` : null,
    non: un ? "Le laisser dans la liste" : "Les laisser dans la liste",
    liste: un ? "Le voir" : "Voir la liste",
    masquer: un ? "Le masquer" : "Masquer la liste",
    autres: n > o.montrees ? `et ${n - o.montrees} ${n - o.montrees > 1 ? "autres" : "autre"}` : null,
  };
}

/**
 * Ce qui suit « Oui, les écarter » (la réponse de tri_ecarter_mal_notes) : écarté (le message, et ce que la fin compte) ; carte
 * périmée (une décision prise ailleurs : rien n'est écrit, la carte se relit, la phrase de la base) ; autre refus (dit tel quel).
 */
export function apresEcartGroupe(
  r: { n: number; gestes: string[] } | { error: string; perimee: boolean },
  pour: string,
): { message: string | null; gestes: string[]; ecartes: number; erreur: string | null; relire: boolean } {
  // Périmée : la carte se relit d'elle-même ; on dit que rien n'est écrit, sans demander de recharger.
  if ("error" in r) return { message: null, gestes: [], ecartes: 0, erreur: r.perimee ? TEXTE_GROUPE_PERIME : r.error, relire: r.perimee };
  return { message: messageGroupe(r.n, pour), gestes: r.gestes, ecartes: r.n, erreur: null, relire: false };
}

/** Carte groupée périmée (une décision prise ailleurs entre la lecture et l'appui) : rien n'est écrit, la carte se relit. */
export const TEXTE_GROUPE_PERIME = "La liste a changé entre-temps : rien n'a été écarté. La carte est à jour, vérifiez le nombre.";

/** Le message après l'écart de la carte groupée (avec « Annuler »). */
export function messageGroupe(n: number, pour: string): string {
  return n > 1 ? `${n} chantiers écartés pour ${pour} : notés 2 sur 5 ou moins.` : `1 chantier écarté pour ${pour} : noté 2 sur 5 ou moins.`;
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

/** Le geste qui s'enregistre dit « Enregistrement… » (garde : le oui ; ecarte : le non ; plus_tard : « Revoir à une date »). */
export function boutonEnCours(decision: "garde" | "ecarte" | "plus_tard" | null | undefined): "oui" | "non" | "revoir" | null {
  return decision === "garde" ? "oui" : decision === "ecarte" ? "non" : decision === "plus_tard" ? "revoir" : null;
}
