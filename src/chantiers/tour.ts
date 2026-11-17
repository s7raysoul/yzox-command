import { delaiCourt, ecartJours, finEnqueteCourte, jourDelaiOffre, titreAffiche } from "./aujourdhui";
import type { QualiteDeposant } from "./lecture-tour";
import type { LigneChantier } from "./rail";

// « Faire le tour » (lot 6, maquette D) : module pur. Le choix et l'ordre des décisions sont ceux de la base (tour_du_jour,
// migration 20261117350000 : encore à décider selon la règle de Nouveau, l'échéance d'ici après-demain (TOUR_JOURS_DEFAUT, lecture-tour.ts), le jour
// d'échéance, puis la note ;
// lu par lireTourDuJour) ; ici, l'avancement (« 1 sur 12 », « Passer ») et ce que disent le bouton de l'accueil, la carte, la
// question et la fin. Aucune décision ici : les gestes sont ceux du module des décisions (useDecisions).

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

/** Un tour commencé, repris (ergonome 2, N6) : « Vous reprenez à la carte 4 sur 12. » ; à la première carte, rien à dire. */
export function texteReprise(e: EtatTour): string | null {
  if (e.position <= 0 || e.position >= e.cles.length) return null;
  return `Vous reprenez à la carte ${e.position + 1} sur ${e.cles.length}.`;
}

/**
 * La ligne de reprise, sous la barre du haut (dernier passage à l'écran : en message, elle cachait la ligne des lettres) : dite
 * tant que la carte reprise est montrée, plus après le premier geste.
 */
export function annonceDeReprise(reprise: { texte: string; cle: string } | null, carteMontree: string | null): string | null {
  return reprise && carteMontree === reprise.cle ? reprise.texte : null;
}

/** Le bouton de l'accueil quand un tour est commencé (ergonome 2, N6) : « Reprendre le tour (4 sur 12) » ; sinon null. */
export function texteBoutonReprise(e: EtatTour | null): string | null {
  if (!e || e.position <= 0 || e.position >= e.cles.length) return null;
  return `Reprendre le tour (${texteAvancement(e)})`;
}

/**
 * Les traits de la barre d'avancement : décidés, passés (ergonome 2, N12 : une carte passée n'est pas « faite », elle n'a pas la
 * couleur d'une décision), celui en cours, à venir. Une décision annulée (« Annuler » du message) compte comme passée, comme
 * dans le bilan de la fin (vu au navigateur : son trait restait vert).
 */
export function traits(e: EtatTour, annulees: ReadonlySet<string> = new Set()): ("fait" | "passe" | "courant" | "a_venir")[] {
  const passees = new Set(e.passees);
  return e.cles.map((c, k) =>
    k < e.position ? (passees.has(c) || annulees.has(c) ? "passe" : "fait") : k === e.position ? "courant" : "a_venir",
  );
}

// ——— Les mots ———

/**
 * Sous le bouton de l'accueil : « 12 chantiers à décider, le plus pressé d'abord » (les bons, douze au plus ; la carte groupée
 * vient en plus et n'est pas comptée). Aucun bon mais des mal notés : le tour existe quand même, avec la seule carte groupée
 * (« 53 chantiers mal notés à écarter »). Ni l'un ni l'autre : null (pas de bouton).
 */
export function texteBoutonTour(n: number | { bons: number; malNotes: number }): string | null {
  const { bons, malNotes } = typeof n === "number" ? { bons: n, malNotes: 0 } : n;
  // Le nombre dit ce qu'il compte (contrôle d'ensemble, G2) : ce qui ferme d'ici après-demain, la règle du tour.
  if (bons > 0) return bons === 1 ? "1 chantier à décider d'ici après-demain" : `${Math.min(bons, CARTES_PAR_TOUR)} chantiers à décider d'ici après-demain, le plus pressé d'abord`;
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
export function questionDuTour(sorte: SorteTour, o: { choisie: string | null; cochees: string; toutLeGroupe?: boolean; nombre?: number }): string {
  // Tout le groupe : « vos 5 entreprises » quand le nombre est connu (ergonome 2, section 4), sinon « tout le groupe ».
  const groupe = o.nombre && o.nombre > 1 ? `vos ${o.nombre} entreprises` : "tout le groupe";
  const pour = o.choisie ?? (o.toutLeGroupe && o.cochees ? groupe : o.cochees);
  if (sorte === "offre") return pour ? `On prépare l'offre pour ${pour} ?` : "On prépare l'offre ?";
  return pour ? `On le garde pour ${pour} ?` : "On le garde ?";
}

/**
 * Sous la question d'une mise à l'enquête, ce que « Oui, le garder » prépare (ergonome 2, N3 ; une lettre par entreprise, jamais
 * de lettre commune) : « Une lettre se prépare pour Chauffage et Charpente. Rien n'est envoyé. », « … pour vos 5 entreprises. ».
 * Rien pour un appel d'offres (« Oui » prépare l'offre, la question le dit), ni sans entreprise cochée (le panneau demande pour
 * qui). Le geste ne change pas.
 */
export function lettresAnnoncees(sorte: SorteTour, o: { choisie: string | null; cochees: string; toutLeGroupe?: boolean; nombre?: number }): string | null {
  if (sorte !== "chantier") return null;
  const pour = o.choisie ?? (o.toutLeGroupe && o.nombre && o.nombre > 1 && o.cochees ? `vos ${o.nombre} entreprises` : o.cochees);
  if (!pour) return null;
  const plusieurs = !o.choisie && (o.toutLeGroupe || / et |, /.test(o.cochees));
  return `${plusieurs ? "Une lettre par entreprise se prépare, pour" : "Une lettre se prépare pour"} ${pour}. Rien n'est envoyé.`;
}

/**
 * Les trois boutons de chaque carte (décision du patron, 17.11.2026) : Oui, Non, Passer (qui n'écrit rien) ; « Plus tard » en
 * lien discret sous les boutons, seulement quand une date de report existe. Un seul mot par geste, partout (contrôle
 * d'ensemble, G4) : « Non, écarter » pour un appel d'offres comme pour une enquête, « Plus tard » comme sur la page d'un
 * chantier.
 */
export function boutonsDuTour(sorte: SorteTour, plusTardPossible: boolean): { oui: string; non: string; passer: string; revoir: string | null } {
  const revoir = plusTardPossible ? "Plus tard" : null;
  if (sorte === "offre") return { oui: "Oui, préparer l'offre", non: "Non, écarter", passer: "Passer", revoir };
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
  /** Parmi les passées du tour, celles qui ferment aujourd'hui : elles ne reviendront pas au tour de demain. */
  passeesSansRetour?: number;
  /** Les bons qui ferment encore d'ici après-demain (la base), passés du jour compris. */
  presses?: number;
  /** Les mêmes, sans les passés du jour : ce que « Continuer » peut encore montrer. */
  aMontrer?: number;
  vide?: boolean;
  /** Les mal notés laissés dans la liste (« Les laisser dans la liste »), dits à la fin. */
  malNotesLaisses?: number;
  /** Les mal notés écartés d'un coup (la carte groupée) : comptés comme décidés. */
  malNotesEcartes?: number;
}): { titre: string; texte: string; passees: string | null; reussi: boolean; continuer: string | null; pressent: boolean } {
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
  const passees = textePassees(o.passees, o.passeesSansRetour ?? 0);
  // Un nombre par geste (contrôle d'ensemble, G2) : la phrase dit combien il en reste ; le bouton ne le répète pas quand il
  // les montre tous (« Continuer le tour »), et dit « les 12 suivants » quand il en reste plus qu'un tour.
  const continuer = aMontrer > 0 ? (aMontrer > CARTES_PAR_TOUR ? `Continuer : les ${CARTES_PAR_TOUR} suivants` : "Continuer le tour") : null;
  const laisses = o.malNotesLaisses ?? 0;
  const ecartes = o.malNotesEcartes ?? 0;
  // Les mal notés laissés : dits en mots (leur nombre était sur la carte groupée, juste avant).
  const malNotes = laisses > 0 ? ` ${laisses > 1 ? "Les chantiers notés 2 sur 5 ou moins restent" : "Le chantier noté 2 sur 5 ou moins reste"} dans la liste.` : "";
  // L'écart groupé se dit à part : « 53 décisions prises sur 65 » mêlait les cartes du tour et la carte groupée.
  const ecartesEnMots = ecartes > 1 ? `${ecartes} chantiers notés 2 sur 5 ou moins écartés` : "1 chantier noté 2 sur 5 ou moins écarté";
  // Ce qui ferme encore d'ici après-demain : seulement ce que « Continuer » peut montrer (« Il en reste 2 qui ferment d'ici
  // après-demain. ») ; « 14 ferment encore (les 12 passés compris) » obligeait à relire. Tous passés : en mots.
  const ferment = `${chantiers(presses)} ${presses > 1 ? "ferment" : "ferme"} encore d'ici après-demain`;
  const phrasePresses =
    aMontrer === 0
      ? presses > 1
        ? "Ceux qui ferment d'ici après-demain, vous les avez passés aujourd'hui."
        : "Celui qui ferme d'ici après-demain, vous l'avez passé aujourd'hui."
      : `Il en reste ${aMontrer} qui ${aMontrer > 1 ? "ferment" : "ferme"} d'ici après-demain.`;
  const pressent = presses > 0;
  const texte = (pressent ? phrasePresses : dansLaListe) + malNotes;
  if (o.vide) {
    // Le tour se compose vide parce que tout ce qui presse a été passé aujourd'hui (relecteur, point 2) : pas « Rien de pressé ».
    if (pressent && aMontrer === 0) {
      return { titre: `${presses > 1 ? "Vous les avez passés" : "Vous l'avez passé"} aujourd'hui.`, texte: `${ferment}.`, passees: null, reussi: true, continuer: null, pressent };
    }
    return { titre: "Rien de pressé aujourd'hui.", texte: dansLaListe, passees: null, reussi: true, continuer: null, pressent: false };
  }
  const decidees = o.decidees ?? 0;
  // Rien de décidé, même sans carte passée (le tour n'avait que la carte groupée, laissée dans la liste) : jamais « 0 décision
  // prise. » avec le rond coché (vu au navigateur).
  if (decidees === 0 && ecartes === 0) return { titre: "Rien n'a été décidé.", texte, passees, reussi: false, continuer, pressent };
  if (presses === 0) return { titre: "Le plus pressé est fait.", texte: ecartes > 0 ? `${ecartesEnMots}. ${texte}` : texte, passees, reussi: true, continuer: null, pressent };
  if (decidees === 0 && ecartes > 0) return { titre: `${ecartesEnMots.charAt(0).toUpperCase()}${ecartesEnMots.slice(1)}.`, texte, passees, reussi: true, continuer, pressent };
  const titre = o.passees > 0 ? `${decidees} ${decidees > 1 ? "décisions prises" : "décision prise"} sur ${decidees + o.passees}.` : `${decidees} ${decidees > 1 ? "décisions prises" : "décision prise"}.`;
  return { titre, texte: ecartes > 0 ? `${ecartesEnMots}. ${texte}` : texte, passees, reussi: true, continuer, pressent };
}

/**
 * Les passées du tour, à la fin : celles qui ferment aujourd'hui ne reviendront pas au tour de demain (ergonome 2, point 8).
 * « 3 chantiers passés : 2 reviendront au tour de demain, 1 ferme aujourd'hui et ne reviendra pas. »
 */
export function textePassees(n: number, sansRetour: number): string | null {
  if (n <= 0) return null;
  const s = Math.min(Math.max(sansRetour, 0), n);
  const r = n - s;
  const tete = `${chantiers(n)} ${n > 1 ? "passés" : "passé"}`;
  if (s === 0) return `${tete} : ${n > 1 ? "ils reviendront" : "il reviendra"} au tour de demain.`;
  if (r === 0) return `${tete} : ${n > 1 ? "ils ferment aujourd'hui, ils ne reviendront pas" : "il ferme aujourd'hui, il ne reviendra pas"}.`;
  return `${tete} : ${r} ${r > 1 ? "reviendront" : "reviendra"} au tour de demain, ${s} ${s > 1 ? "ferment aujourd'hui et ne reviendront pas" : "ferme aujourd'hui et ne reviendra pas"}.`;
}

/** Le chantier ferme-t-il aujourd'hui (l'offre à rendre, la fin de l'enquête) ? Passé, il ne reviendra pas au tour de demain. */
export function fermeAujourdhui(l: Pick<LigneChantier, "sorte" | "delaiOffreJour" | "finEnquete">, jour: string): boolean {
  const echeance = l.sorte === "appel_offres" ? jourDelaiOffre(l) : l.sorte === "enquete" ? (l.finEnquete ?? null) : null;
  return echeance === jour;
}

/**
 * Le message de « Passer » dans le tour : « Morges passé : il reviendra au tour de demain. », sauf quand il ferme aujourd'hui
 * (ergonome 2, point 8) : « Chêne-Bougeries passé. Il ferme aujourd'hui à 16 h : il ne reviendra pas. »
 */
export function textePasseDuTour(l: Pick<LigneChantier, "sorte" | "delaiOffreJour" | "delaiOffreHeure" | "finEnquete">, lieu: string, jour: string): string {
  if (!fermeAujourdhui(l, jour)) return `${lieu} passé : il reviendra au tour de demain.`;
  if (l.sorte === "enquete") return `${lieu} passé. L'enquête finit aujourd'hui : il ne reviendra pas.`;
  const heure = (delaiCourt(l, jour) ?? "").replace(/^Aujourd'hui ?/, "");
  const quand = heure ? (heure.startsWith("avant") ? ` ${heure}` : ` à ${heure}`) : "";
  return `${lieu} passé. Il ferme aujourd'hui${quand} : il ne reviendra pas.`;
}

// « près » et « devant » : Corcelles-près-Payerne, Chavannes-près-Renens, Vuisternens-devant-Romont (vu au navigateur).
const PETITS_MOTS = new Set(["de", "du", "des", "la", "le", "les", "lès", "sur", "sous", "près", "devant", "en", "et", "aux", "au", "à"]);

/**
 * Le nom de la commune à l'affichage, avec ses majuscules (ergonome 2 : « Le vaud » → « Le Vaud », « Chêne-bougeries » →
 * « Chêne-Bougeries », « Romanel-sur-lausanne » → « Romanel-sur-Lausanne ») : la donnée n'est pas changée. Les petits mots
 * (sur, de, la…) restent en minuscules, sauf au début.
 */
export function communeEnClair(commune: string | null | undefined): string | null {
  const c = commune?.trim();
  if (!c) return null;
  const morceaux = c.split(/([\s-]+)/);
  let mot = 0;
  return morceaux
    .map((m) => {
      if (/^[\s-]*$/.test(m)) return m;
      const premier = mot++ === 0;
      const apostrophe = /^([ld]['’])(.+)$/i.exec(m);
      if (apostrophe && !premier) return `${apostrophe[1].toLowerCase()}${majusculeDevant(apostrophe[2])}`;
      if (!premier && PETITS_MOTS.has(m.toLowerCase())) return m.toLowerCase();
      return majusculeDevant(m);
    })
    .join("");
}

const majusculeDevant = (t: string) => `${t.charAt(0).toUpperCase()}${t.slice(1)}`;

/** Le lieu d'une carte du tour : la commune (avec ses majuscules), sinon l'objet, sinon « Chantier ». */
export function lieuDuTour(l: Pick<LigneChantier, "commune"> & Parameters<typeof titreAffiche>[0]): string {
  return communeEnClair(l.commune) ?? titreAffiche(l) ?? "Chantier";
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
    // Ergonome 2, section 4 : ce qui ferme d'ici après-demain (la fenêtre du tour), noté 2 ou moins pour chaque entreprise.
    detail: `${un ? "chantier qui ferme" : "chantiers qui ferment"} d'ici après-demain, ${un ? "noté" : "notés"} ${NOTE_MAL_NOTES} sur 5 ou moins pour ${o.pour === POUR_TOUTES ? "chacune de vos entreprises" : o.pour}`,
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

/** « Pour qui » de la carte groupée sans entreprise choisie. */
export const POUR_TOUTES = "toutes vos entreprises";

/**
 * La note d'une ligne de la carte groupée (ergonome 2, N2) : celle de l'entreprise choisie (« Charpente 1/5 », jamais la 5/5
 * d'une autre) ; avec « Toutes », la meilleure parmi les entreprises choisies qui l'ont encore à trier (l'écran passe
 * notesADecider ; « au mieux » : toutes sont à 2 ou moins), comme note_tri. null sans note.
 */
export function noteDansLaGroupee<T extends { entreprise: string; note: number | null; choisie?: boolean }>(
  notes: readonly T[],
  choix: string | null,
): { note: T & { note: number }; auMieux: boolean } | null {
  // `notes` porte une entrée par entreprise active, choisie ou non (la base) : seules les choisies comptent, comme note_tri.
  const avecNote = notes.filter((n): n is T & { note: number } => n.choisie !== false && typeof n.note === "number");
  if (choix) {
    const n = avecNote.find((x) => x.entreprise === choix);
    return n ? { note: n, auMieux: false } : null;
  }
  const meilleure = [...avecNote].sort((a, b) => b.note - a.note)[0];
  return meilleure ? { note: meilleure, auMieux: avecNote.length > 1 } : null;
}

/**
 * Après « Annuler » de l'écart groupé (ergonome 2, point 9 ; la base, tri_annuler_gestes, migration 20261117500000) : un geste
 * par entreprise ; gestesAnnules défaits, gestesDeja qui l'étaient déjà (annulés ailleurs, ou toutes leurs décisions reprises
 * depuis), deja décisions laissées telles quelles. Les nombres de la base, sans déduction.
 * Tout défait : « Écart annulé : les 124 chantiers sont de nouveau à trier. » ; en partie : « 4 écarts annulés, 1 l'était
 * déjà. » ; quelques décisions reprises depuis : « Écart annulé, sauf 2 décisions reprises depuis : elles restent telles
 * quelles. » ; les deux (relecteur, 17.11.2026) : « 4 écarts annulés, 1 l'était déjà. Sauf 2 décisions reprises depuis : elles
 * restent telles quelles. » ; rien : « Rien à annuler : … ».
 */
export function messageAnnulationGroupe(ecartes: number, r: { n: number; gestesAnnules: number; gestesDeja: number; deja: number }): string {
  if (r.gestesAnnules === 0 || r.n === 0) return r.gestesDeja > 1 ? "Rien à annuler : ces écarts l'étaient déjà." : "Rien à annuler : cet écart l'était déjà.";
  const reprises = r.deja > 1 ? `${r.deja} décisions reprises depuis : elles restent telles quelles` : "1 décision reprise depuis : elle reste telle quelle";
  if (r.gestesDeja > 0) {
    const enPartie = `${r.gestesAnnules} ${r.gestesAnnules > 1 ? "écarts annulés" : "écart annulé"}, ${r.gestesDeja} ${r.gestesDeja > 1 ? "l'étaient" : "l'était"} déjà.`;
    return r.deja > 0 ? `${enPartie} Sauf ${reprises}.` : enPartie;
  }
  if (r.deja > 0) return `Écart annulé, sauf ${reprises}.`;
  return `Écart annulé : ${ecartes > 1 ? `les ${ecartes} chantiers sont` : "le chantier est"} de nouveau à trier.`;
}

/**
 * Le refus d'« Annuler » (un droit, une décision de l'ancien Tri, une offre déposée depuis : rien n'est défait) : la phrase de
 * la base telle quelle. Le message la précède déjà de « Annulation impossible : » ; on ne le répète pas.
 */
export function refusAnnulation(error: string): string {
  return error.replace(/^Annulation impossible : /, "");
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

/** Le geste qui s'enregistre dit « Enregistrement… » (garde : le oui ; ecarte : le non ; plus_tard : « Plus tard »). */
export function boutonEnCours(decision: "garde" | "ecarte" | "plus_tard" | null | undefined): "oui" | "non" | "revoir" | null {
  return decision === "garde" ? "oui" : decision === "ecarte" ? "non" : decision === "plus_tard" ? "revoir" : null;
}

const motsDe = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((m) => m.length > 2);

/**
 * La raison de la note se montre sous l'objet, sauf quand elle le répète presque mot pour mot (ergonome 2, N11 : Borex) : plus
 * des trois quarts de ses mots sont déjà dans l'objet.
 */
export function raisonAMontrer(raison: string | null | undefined, objet: string | null | undefined): string | null {
  const r = raison?.trim();
  if (!r) return null;
  const dansObjet = new Set(motsDe(objet ?? ""));
  const mots = motsDe(r);
  if (mots.length === 0 || dansObjet.size === 0) return r;
  const repris = mots.filter((m) => dansObjet.has(m)).length;
  return repris / mots.length > 0.75 ? null : r;
}

/**
 * Une carte du tour notée 2 ou moins pour les entreprises du choix (20261117500000, 20261117510000) : elle n'est pas dans la
 * carte groupée parce qu'une lettre a pu partir (ouverte dans la messagerie, imprimée, exportée en Word). La carte dit pourquoi
 * elle est là, au lieu de se contredire : « Noté 1 sur 5 pour Charpente : il est là parce que sa lettre a peut-être déjà été
 * envoyée. » L'entreprise nommée est celle de la lettre (lettresAPuPartirPour, rendu par la base) ; plusieurs : « leurs
 * lettres ». notes : celles que la carte montre (l'entreprise choisie, ou les choisies encore à décider). Une entreprise pas
 * encore notée, ou une bien notée : rien (la note se lit d'elle-même).
 */
export function pourquoiIciMalNote(
  notes: readonly { entreprise: string; nomCourt: string; note: number | null }[],
  lettre: { lettreAPuPartir?: boolean; lettresAPuPartirPour?: readonly string[] },
): string | null {
  if (lettre.lettreAPuPartir !== true || notes.length === 0) return null;
  if (notes.some((n) => n.note === null || n.note > NOTE_MAL_NOTES)) return null;
  const pour = new Set(lettre.lettresAPuPartirPour ?? []);
  const avecLettre = notes.filter((n) => pour.has(n.entreprise)).sort((a, b) => (b.note ?? -1) - (a.note ?? -1));
  if (avecLettre.length === 0) {
    // La base dit qu'une lettre a pu partir sans que son entreprise soit sur la carte : on ne nomme personne.
    const meilleure = [...notes].sort((a, b) => (b.note ?? -1) - (a.note ?? -1))[0];
    return `Noté ${meilleure.note} sur 5 pour ${meilleure.nomCourt} : il est là parce qu'une lettre a peut-être déjà été envoyée.`;
  }
  const notesEnMots = avecLettre.map((n, k) => (k === 0 ? `${n.note} sur 5 pour ${n.nomCourt}` : `${n.note} pour ${n.nomCourt}`));
  const liste = notesEnMots.length > 1 ? `${notesEnMots.slice(0, -1).join(", ")} et ${notesEnMots.at(-1)}` : notesEnMots[0];
  const lettres = avecLettre.length > 1 ? "leurs lettres ont" : "sa lettre a";
  return `Noté ${liste} : il est là parce que ${lettres} peut-être déjà été envoyée${avecLettre.length > 1 ? "s" : ""}.`;
}
