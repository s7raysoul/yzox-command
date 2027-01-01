"use client";

import { CalendarClock, FileX, History, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Material } from "@/brand/material";
import {
  jourLong,
  listeCourte,
  listeNoms,
  majuscule,
  nomClient,
  titreAffiche,
} from "@/chantiers/aujourdhui";
import type { LigneChantier } from "@/chantiers/rail";
import { Bouton } from "@/kit/bouton";
import { iconeDuMetier } from "@/kit/icone-entreprise";
import { useMessage, usePauseMessage } from "@/kit/message";
import { Option, OptionCase, Panneau } from "@/kit/panneau";
import { dismissReadyQuote, undoDismissReadyQuote } from "@/today/actions";
import {
  discardProject,
  snoozeProject,
  undoDecision,
  defaireLettresGardees,
  type TriageReason,
  type TriageResult,
  type TriageUndo,
} from "@/app/(app)/_decisions/gestes-actions";
import { garderChantier, remettreATrier } from "./actions";
import { DECIDE_ENTRE_TEMPS, TOUTES_AVAIENT_DECIDE } from "@/triage/gestes";
import { avecEntreprise } from "@/chantiers/chantiers";
import { useEntrepriseDuLien, useFiltresDuLien } from "@/kit/entreprise-du-lien";
import { annulerPile, etatApresEchec, lettresANettoyer, messageApresAnnulation, pileApresChangement, planChangement, type Pas } from "./changer";
import { placerLignes } from "./places";
import { datesPlusTard, permisVaud, plusTardPossiblePour } from "./plus-tard";
import { motsDuPanneauGarder, pourLesCochees } from "./mots-garder";
import { optionsDuMessage } from "./message-geste";
import { avisPortee, entreprisesDuGeste, garderSansPanneau, optionsDuGeste, pourMessage, pourQui, resteADecider, texteLaissees } from "./regle";
import { texteSuiteGarde, type SuiteGarde } from "./suite-garde";
import { texteApresReprise, texteConfirmation, texteSuppression, type Reprise } from "./reprise";
import { entreprisesParNote, proposeesPourGarder, raisonDe } from "./raison";
import { CartesAuGarder } from "../_carte/cartes-au-garder";

// Module commun des décisions (lot 3) : les gestes d'Aujourd'hui (cartes du téléphone et colonnes de l'ordinateur, rendues
// toutes deux, une seule visible), de la liste des chantiers par étape (/chantiers) et de la page d'un chantier
// (/chantiers/[id]) passent par ce seul fournisseur : un seul état, un seul jeu de panneaux, et regle.ts pour la portée d'une
// décision (lot 11 : par entreprise ; l'entreprise choisie en haut seule, sinon les cochées ou tout le groupe). Un écran ne
// copie jamais ces gestes : il pose <Decisions> et appelle useDecisions().
//
// Règles du kit (src/kit/message.tsx) : la décision s'écrit en base au moment du geste, par les actions du Tri (fonctions SQL
// tri_decider) ; « Annuler » défait exactement ce geste, par son identifiant (undoDecision : tri_annuler_geste ;
// undoDismissReadyQuote) ; onFin ne sert qu'à retirer la ligne
// restée en place. Comme le Tri (tri/deck.tsx, decide) : le message et « Annuler » paraissent tout de suite, avant la réponse
// du serveur ; « Annuler » touché pendant l'enregistrement attend la réponse puis défait la décision. Chaque action rafraîchit
// la page (revalidatePath) : la phrase et les nombres suivent ; la ligne décidée reste à sa place tant que le message est là.
//
// Chaque décision a son propre repère (jeton) : la fin d'un message ne retire la ligne que si elle porte encore cette décision
// (un « Changer » qui remplace le message ne la fait pas disparaître). Pendant une écriture, la ligne n'a ni ✕ ni ✓.

/** nom : le nom complet (« FS Sanitaire et Chauffage »), dit en tête des panneaux qui décident ; à défaut, le nom court. */
export type EntrepriseCourte = { id: string; court: string; nom?: string; material: Material };
/**
 * Les listes à décider de l'écran : leurs places sont comptées à part. « page » : la page d'un chantier (une seule ligne) ;
 * « autres » : une liste hors des étapes (plus tard, délai encore loin…).
 */
export type ListeDecidable = "trier" | "decider" | "page" | "autres";

type Decision = "garde" | "ecarte" | "plus_tard";
export type EnPlace = {
  ligne: LigneChantier;
  liste: ListeDecidable;
  decision: Decision;
  index: number;
  entreprises: string[];
  /** Toutes les annulations depuis le « Garder » d'origine (vide tant que l'écriture n'a pas répondu). */
  pile: Pas<TriageUndo>[];
  /** Repère de la décision qui tient la ligne. */
  jeton: number;
  /** Une écriture est en cours : ni ✕, ni ✓, ni « Changer ». */
  enCours: boolean;
  /** Le panneau « Changer » la vise : elle ne se retire pas (aRetirer : la fin de son message est arrivée entre-temps). */
  epinglee?: boolean;
  aRetirer?: boolean;
};
/**
 * ecrites / laissees : rendus par les actions du Tri (tri_decider avec p_sans_ecraser, migration 270000) pour un geste qui
 * vise plusieurs entreprises ; entreprises = ecrites. Pour une seule entreprise : ecrites = elle, laissees = [].
 */
type ArgsDecider = {
  ligne: LigneChantier;
  liste: ListeDecidable;
  index: number;
  decision: Decision;
  entreprises: string[];
  /** Le message de réussite par défaut (montré à la réponse du serveur). */
  texte: string;
  ecrire: () => Promise<Resultat>;
  /** « Voir » dans le message : là où le chantier se trouve maintenant. */
  voir?: string;
  motsAttendus: string[];
  /** « Garder Onex » : pour dire l'erreur sur la ligne. */
  geste: string;
  /** Le message juste une fois la réponse arrivée (ce qui s'est vraiment passé) ; null : le texte par défaut. */
  texteApres?: (r: Resultat) => string | null;
  /** Après un geste réussi (écrit) : « Garder » ouvre ensuite la carte des entreprises gardées qui en ont besoin. */
  apres?: (r: Resultat) => void;
};

type Resultat = TriageResult & { entreprises?: string[]; reseau?: boolean; suite?: SuiteGarde | null; ecrites?: string[]; laissees?: string[] };

type Contexte = {
  /** Lignes à montrer : celles de la lecture, avec les lignes décidées restées à leur place (elles comptent dans le plafond). */
  affichees: (lignes: readonly LigneChantier[], max: number | "toutes", liste: ListeDecidable) => { ligne: LigneChantier; enPlace: EnPlace | null }[];
  garder: (ligne: LigneChantier, index: number, liste: ListeDecidable) => void;
  /**
   * « Modifier pour qui » sous « Oui, le garder » (le tour, B1) : le panneau « Garder pour » s'ouvre toujours, avec les
   * entreprises que « Garder » coche d'office (cochees : notées 4 ou 5, la règle de la page d'un chantier), décochables.
   */
  choisirPourQui: (ligne: LigneChantier, index: number, liste: ListeDecidable) => void;
  ecarter: (ligne: LigneChantier, index: number, liste: ListeDecidable) => void;
  /** « Plus tard » directement (la page d'un chantier l'offre à côté d'« Écarter ») ; sans date possible, rien ne s'ouvre. */
  plusTard: (ligne: LigneChantier, index: number, liste: ListeDecidable) => void;
  /** Un « Plus tard » est-il possible pour cette ligne (une date avant la fermeture, ou le permis à Vaud) ? */
  plusTardPossible: (ligne: LigneChantier) => boolean;
  changer: (cle: string) => void;
  /**
   * Les lignes décidées tenues à leur place (dans la liste où on les a décidées) tant que leur message est là : elles ne
   * comptent plus dans le nombre de leur liste, et n'apparaissent pas ailleurs (relue, la ligne a déjà changé d'étape).
   */
  tenues: ReadonlySet<string>;
  /**
   * Les envois en suspens arrivés après la page (Chantiers : ils se lisent avec des listes qui arrivent morceau par morceau) :
   * ils remplacent ceux que la page a donnés (EnvoisEnSuspensRecus).
   */
  recevoirEnvoisEnSuspens: (etats: Readonly<Record<string, "en_cours" | "non_confirme">>) => void;
  /** La décision prise sur cette ligne pendant que son message est là (écriture en cours, entreprises, « Changer »). */
  etatDe: (cle: string) => EnPlace | null;
  /**
   * « Remettre à trier » un chantier décidé (gardé, écarté, plus tard, mis de côté) : la décision que l'écran montre
   * (reprise.decidedAt) est défaite par remettreATrier, et ses lettres et offres jamais envoyées sont supprimées ; s'il y en a,
   * un panneau dit d'abord lesquelles. L'écran ne propose le geste que si le serveur l'a jugé possible (reprise.ts).
   */
  reprendre: (ligne: LigneChantier, reprise: Reprise) => void;
  /** Un « Remettre à trier » est en cours pour cette ligne. */
  reprise: (cle: string) => "en_cours" | null;
  /** « Ne pas l'envoyer » d'un devis prêt jamais envoyé (panneau, puis « Annuler »). */
  nePasEnvoyer: (ligne: LigneChantier) => void;
  /** Tous les noms (« Chauffage, Plâtrerie et Charpente ») : messages, panneaux. */
  noms: (ids: readonly string[]) => string;
  /** Les noms sur une ligne : deux au plus, sinon « Menuiserie + 4 autres » (l'entreprise choisie à l'écran en premier). */
  nomsLigne: (ids: readonly string[]) => string;
  /** Les entreprises que « Garder » coche d'office pour cette ligne (celles que la base coche). */
  cochees: (ligne: LigneChantier) => string[];
  /** Il reste une entreprise à décider sur cette ligne ; sinon, aucun geste de tri (✕ ✓ absents, gestes refusés). */
  decidable: (ligne: LigneChantier) => boolean;
  /** L'entreprise choisie en haut de l'écran (sa note se lit sur chaque ligne) ; null : toutes. */
  idChoisie: string | null;
  /** L'erreur de la dernière décision de cette ligne (dite sur la ligne même). */
  erreurDe: (cle: string) => string | null;
  /**
   * Les lettres qui se préparent après un « Garder » fait sur cet écran (étape 9, N13) : leur chantier et son nom, pour que
   * l'accueil les dise tout de suite, sans rechargement, jusqu'à ce que la lecture les montre.
   */
  lettresQuiSePreparent: readonly { projectId: string; nom: string }[];
  /** Les lignes dont la décision a été entièrement défaite par « Annuler » (le tour ne la compte plus comme prise). */
  annulees: ReadonlySet<string>;
};

const Contexte = createContext<Contexte | null>(null);

export function useDecisions() {
  const c = useContext(Contexte);
  if (!c) throw new Error("useDecisions() doit être appelé sous <Decisions>.");
  return c;
}

/**
 * Les envois en suspens lus après l'arrivée de la page (ou avec elle) : posé dans la page sous <Decisions>, il les donne au
 * module (la fenêtre « Changer » les dit avec les mots de texte-envoi.ts). Ne rend rien.
 */
export function EnvoisEnSuspensRecus({ etats }: { etats: Readonly<Record<string, "en_cours" | "non_confirme">> }) {
  const { recevoirEnvoisEnSuspens } = useDecisions();
  useEffect(() => recevoirEnvoisEnSuspens(etats), [etats, recevoirEnvoisEnSuspens]);
  return null;
}

const RAISONS: { value: TriageReason; label: string; offreSeulement?: boolean }[] = [
  { value: "trop_petit", label: "Trop petit" },
  { value: "trop_loin", label: "Trop loin" },
  { value: "pas_notre_metier", label: "Pas notre métier" },
  { value: "deja_attribue", label: "Déjà attribué" },
  { value: "carnet_plein", label: "Carnet de commandes plein" },
  { value: "delai_trop_court", label: "Délai trop court", offreSeulement: true },
  { value: "autre", label: "Une autre raison" },
];

/** Comme le Tri (KEEP_GAP_MS) : un second appui sur la même ligne dans la demi-seconde ne décide rien. */
const ECART_APPUIS_MS = 500;
/** La réponse s'est perdue : l'écriture a peut-être eu lieu ; la page se relit pour le montrer. */
const RESEAU = "La réponse n'est pas arrivée : la page se relit pour montrer où en est ce chantier.";

/** Libellé en minuscule pour le message (« Neuchâtel écarté : trop loin »). */
const raisonCourte = (r: TriageReason) => (r === "autre" ? null : RAISONS.find((x) => x.value === r)?.label.toLowerCase() ?? null);

/** Nom du chantier dans les messages : sa commune, sinon son titre. */
const nomDe = (l: LigneChantier) => l.commune ?? l.titre ?? "Le chantier";

/** Un message propre d'une action du Tri (« Un autre membre vient de… ») à montrer à la place du nôtre ; sinon null. */
function avisDe(message: string | undefined, motsAttendus: string[]) {
  return message && !motsAttendus.some((m) => message.startsWith(m)) ? message : null;
}

export function Decisions({
  jour,
  entreprises,
  entrepriseChoisie,
  idEntrepriseChoisie = null,
  envoisEnSuspens = {},
  messageJusquAuGesteSuivant = false,
  modeTour = false,
  children,
}: {
  jour: string;
  entreprises: EntrepriseCourte[];
  /** Nom court de l'entreprise choisie ; null pour toutes. */
  entrepriseChoisie: string | null;
  /** Identifiant de l'entreprise choisie : les gestes valent pour elle seule (regle.ts). */
  idEntrepriseChoisie?: string | null;
  /**
   * Les offres réservées pour l'envoi mais pas confirmées (« chantier:entreprise » → en cours, non confirmé) : « Changer » le
   * dit avec les mots de texte-envoi.ts, jamais « Déjà contacté par elle ».
   */
  envoisEnSuspens?: Readonly<Record<string, "en_cours" | "non_confirme">>;
  /**
   * Le tour (« Faire le tour ») : un message qui porte « Annuler » reste jusqu'au geste suivant, au lieu de la règle du kit
   * (10 s au moins, puis le premier appui ailleurs ; message-geste.ts).
   */
  messageJusquAuGesteSuivant?: boolean;
  /**
   * Le tour (« Faire le tour », lot 6) : le message reste jusqu'au geste suivant ; avec « Toutes », « Oui » garde d'un appui
   * pour les entreprises que la question nomme (le message porte « Changer ») ; « Non » ouvre les raisons seules (« pour qui »
   * replié derrière « Modifier ») ; les titres des panneaux reprennent les mots des boutons.
   */
  modeTour?: boolean;
  children: React.ReactNode;
}) {
  const tenu = messageJusquAuGesteSuivant || modeTour;
  const montrerDuKit = useMessage();
  const montrer = useCallback<typeof montrerDuKit>(
    (texte, options) => montrerDuKit(texte, optionsDuMessage(options, tenu)),
    [montrerDuKit, tenu],
  );
  // Les lignes dont la décision a été entièrement défaite (« Annuler ») ; une nouvelle décision sur la ligne l'en retire.
  const [annulees, setAnnulees] = useState<ReadonlySet<string>>(new Set());
  // « Changer » depuis le message (mode tour) : la fonction est définie plus bas.
  const changerRef = useRef<((cle: string) => void) | null>(null);
  const pauseMessage = usePauseMessage();
  const router = useRouter();
  const [enPlace, setEnPlace] = useState<Map<string, EnPlace>>(new Map());
  const [erreurs, setErreurs] = useState<Map<string, string>>(new Map());
  // coches : en « Toutes », les entreprises encore à décider pour qui l'écart ou le report vaudra (toutes cochées d'avance,
  // décochables) ; avec une entreprise choisie, elle seule.
  // Les entreprises que « Garder » vient de garder : leur carte est demandée ensuite, si elle est incomplète (_carte/).
  const [demandeCartes, setDemandeCartes] = useState<{ ids: string[]; numero: number; accueil: string } | null>(null);
  const [fermerCartes, setFermerCartes] = useState(0);
  // Mode tour : la liste « pour qui » de l'écart, repliée tant qu'on ne la demande pas.
  const [cochesOuvertes, setCochesOuvertes] = useState(false);
  const [aEcarter, setAEcarter] = useState<{ ligne: LigneChantier; index: number; liste: ListeDecidable; vue: "raisons" | "plus_tard"; coches: string[] } | null>(null);
  /**
   * Panneau « Changer », figé à son ouverture : la décision en place (sa pile d'annulations et ses entreprises), jamais relue au
   * moment de confirmer. mode « garder » : personne n'était coché d'office, c'est un premier « Garder ».
   */
  const [aChanger, setAChanger] = useState<{
    mode: "changer" | "garder";
    ligne: LigneChantier;
    index: number;
    liste: ListeDecidable;
    coches: string[];
    avant: { entreprises: string[]; pile: Pas<TriageUndo>[]; jeton: number } | null;
  } | null>(null);
  const [devis, setDevis] = useState<LigneChantier | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [reprises, setReprises] = useState<Set<string>>(new Set());
  const [preparees, setPreparees] = useState<{ projectId: string; nom: string }[]>([]);
  // Annonce discrète pour les lecteurs d'écran (zone polie) ; les gestes disent maintenant tout par leur message, à la réponse.
  const [annonce] = useState<{ n: number; texte: string } | null>(null);
  const [aReprendre, setAReprendre] = useState<{ ligne: LigneChantier; reprise: Reprise } | null>(null);
  const derniersAppuis = useRef(new Map<string, number>());
  const jetons = useRef(0);
  // L'entreprise d'un lien ?entreprise= obéi par l'écran : « Voir » mène à la page du chantier pour la même entreprise.
  const lienEntreprise = useEntrepriseDuLien();
  const filtres = useFiltresDuLien();
  // Verrou immédiat par ligne pendant une écriture : deux appuis dans le même instant (avant que l'écran ne se redessine et ne
  // cache ✕ ✓ ou ne ferme le panneau) n'envoient jamais deux fois le même geste. Un geste rejoué en « Toutes » répondrait
  // « Toutes avaient déjà décidé », sans « Annuler », alors que le premier a écrit.
  const enVol = useRef(new Set<string>());
  const prendre = useCallback((cle: string) => (enVol.current.has(cle) ? false : (enVol.current.add(cle), true)), []);
  const rendre = useCallback((cle: string) => void enVol.current.delete(cle), []);

  const parId = useMemo(() => new Map(entreprises.map((e) => [e.id, e])), [entreprises]);
  const nomsDe = useCallback((ids: readonly string[]) => ids.flatMap((id) => (parId.has(id) ? [parId.get(id)!.court] : [])), [parId]);
  const noms = useCallback((ids: readonly string[]) => listeNoms(nomsDe(ids)), [nomsDe]);
  const nomsLigne = useCallback((ids: readonly string[]) => listeCourte(nomsDe(ids), entrepriseChoisie), [nomsDe, entrepriseChoisie]);
  const connues = useMemo(() => new Set(parId.keys()), [parId]);
  // « Garder » : en « Toutes » avec des notes (lot 13), les entreprises notées 4 ou 5 qui n'ont pas encore décidé ; le bouton de
  // la page d'un chantier et le panneau nomment ainsi les mêmes. Sinon la règle de regle.ts.
  const cochees = useCallback(
    (ligne: LigneChantier) => (!idEntrepriseChoisie && ligne.notes.length > 0 ? proposeesPourGarder(ligne, connues) : entreprisesDuGeste(ligne, connues, idEntrepriseChoisie)),
    [connues, idEntrepriseChoisie],
  );
  const decidable = useCallback((ligne: LigneChantier) => resteADecider(ligne, connues, idEntrepriseChoisie), [connues, idEntrepriseChoisie]);
  /**
   * Les options d'un geste (OptionsGeste, src/triage/gestes.ts) : en « Toutes », écrire sans écraser (la base laisse les
   * entreprises qui ont décidé entre-temps) ; avec une entreprise choisie, la vue que l'écran a montrée (sa décision lue sur
   * la ligne, nulle si aucune ou revenue) : la base refuse si elle a changé entre-temps (« a décidé entre-temps »).
   */
  const optionsGeste = useCallback((ligne: LigneChantier, ids?: readonly string[]) => optionsDuGeste(ligne, idEntrepriseChoisie, ids), [idEntrepriseChoisie]);

  const poser = useCallback((valeur: EnPlace) => setEnPlace((m) => new Map(m).set(valeur.ligne.cle, valeur)), []);
  /** Met à jour la ligne seulement si elle porte encore cette décision. */
  const majSi = useCallback(
    (cle: string, jeton: number, maj: Partial<EnPlace>) =>
      setEnPlace((m) => {
        const p = m.get(cle);
        return p && p.jeton === jeton ? new Map(m).set(cle, { ...p, ...maj }) : m;
      }),
    [],
  );
  /** Retire la ligne décidée (seulement si elle porte encore cette décision) ; celles d'après dans la même liste remontent. */
  const retirerSi = useCallback((cle: string, jeton: number | null) => {
    setEnPlace((m) => {
      const parti = m.get(cle);
      if (!parti || (jeton !== null && parti.jeton !== jeton)) return m;
      // Le panneau « Changer » la vise : elle reste, et partira quand il se fermera sans changement.
      if (parti.epinglee) return new Map(m).set(cle, { ...parti, aRetirer: true });
      const suite = new Map<string, EnPlace>();
      for (const [k, v] of m) if (k !== cle) suite.set(k, v.liste === parti.liste && v.index > parti.index ? { ...v, index: v.index - 1 } : v);
      return suite;
    });
  }, []);
  const direErreur = useCallback((cle: string, texte: string | null) => {
    setErreurs((m) => {
      const suite = new Map(m);
      if (texte) suite.set(cle, texte);
      else suite.delete(cle);
      return suite;
    });
  }, []);

  const affichees = useCallback<Contexte["affichees"]>(
    (lignes, max, liste) => placerLignes(lignes, [...enPlace.values()].filter((p) => p.liste === liste), max),
    [enPlace],
  );

  /**
   * « Annuler » d'une ligne : rejoue toute sa pile, de la dernière annulation à la première, jusqu'à « à trier ». À moitié
   * fait (une annulation échoue en chemin) : la ligne reste, gardée pour les entreprises du pas qui tient, et le message dit
   * exactement où en est le chantier, avec un nouvel « Annuler » pour le reste. Rien de défait : l'erreur (« Annulation
   * impossible : … »), la décision tient.
   */
  const annulerLigne = useCallback(
    (place: { ligne: LigneChantier; liste: ListeDecidable; index: number }, pileDepart: Pas<TriageUndo>[], jetonDepart: number): Promise<{ error?: string; voir?: string } | undefined> => {
      const cle = place.ligne.cle;
      // Une fonction interne qui se rappelle elle-même pour le « Annuler » du reste.
      const etape = async (pile: Pas<TriageUndo>[], jeton: number): Promise<{ error?: string; voir?: string } | undefined> => {
        const r = await annulerPile(pile, (u) => undoDecision(u));
        if (r.etat === "a_trier") {
          retirerSi(cle, jeton);
          setAnnulees((m) => new Set(m).add(cle));
          // Plus de lettre à signer : la carte demandée par ce « Garder » se ferme. « Changer » ouvert sur cette ligne (l'« Annuler »
          // touché en tête du panneau, règle 6 du message) : il partirait d'une décision défaite, il se ferme aussi.
          setFermerCartes((n) => n + 1);
          setAChanger((ch) => (ch?.ligne.cle === cle ? null : ch));
          // Ce qui s'est passé, avec les mots du patron (rien ne s'affichait après « Annuler ») : les lettres qui restent, et
          // la phrase du serveur quand une entreprise avait décidé autrement depuis (la page se relit : sa décision reste).
          montrer(messageApresAnnulation(nomDe(place.ligne), r));
          if (r.autreDecision) router.refresh();
          return undefined;
        }
        // Refusé parce qu'une offre est déposée : « Voir » mène au chantier, d'où l'offre se rouvre pour retirer le dépôt.
        if (r.etat === "intact") return { error: r.erreur, voir: refusDuDepot(r.erreur) ? lienDuDepot(place.ligne) : undefined };
        const tient = r.reste.at(-1)!;
        const j = ++jetons.current;
        poser({ ...place, decision: "garde", entreprises: tient.entreprises, pile: r.reste, jeton: j, enCours: false });
        montrer(`${nomDe(place.ligne)} : le changement est défait ; le chantier reste gardé pour ${noms(tient.entreprises)} (${r.erreur})`, {
          annuler: () => etape(r.reste, j),
          accueil: accueilGarder(cle),
          onFin: () => retirerSi(cle, j),
        });
        router.refresh();
        return undefined;
      };
      return etape(pileDepart, jetonDepart);
    },
    [montrer, noms, poser, retirerSi, router],
  );

  /**
   * Une décision sur un chantier : la ligne passe à son état et le message paraît tout de suite, avec « Annuler » ; l'écriture
   * part en même temps. Échec : la ligne revient, et l'erreur est dite sur la ligne même (le message d'une autre décision et
   * son « Annuler » restent). « Annuler » avant la réponse : on attend la réponse, puis on défait ce qui a été écrit.
   */
  // decider se rappelle lui-même pour « Réessayer » (un geste qui n'a pas pu partir faute de réseau).
  const deciderRef = useRef<((args: ArgsDecider) => void) | null>(null);
  const decider = useCallback(
    (args: ArgsDecider) => {
      const { ligne, liste, index, decision, texte } = args;
      const cle = ligne.cle;
      if (!prendre(cle)) return;
      const jeton = ++jetons.current;
      direErreur(cle, null);
      setAnnulees((m) => {
        if (!m.has(cle)) return m;
        const suite = new Set(m);
        suite.delete(cle);
        return suite;
      });
      // Pendant l'écriture, la ligne dit « Enregistrement… » (ni ✕ ni ✓) ; aucun message de réussite avant la réponse du
      // serveur (ergonome, 16.11.2026 : jamais « gardé… · Annuler » pour un geste qui n'aura pas eu lieu).
      poser({ ligne, liste, decision, index, entreprises: args.entreprises, pile: [], jeton, enCours: true });
      void args
        .ecrire()
        .catch((): Resultat => ({ error: RESEAU, reseau: true }))
        .finally(() => rendre(cle))
        .then((r) => {
          // Geste en « Toutes » écrit sans écraser, et toutes les entreprises avaient déjà décidé : rien n'a changé, ce n'est
          // pas une erreur ; le message le dit (sans « Annuler » : rien à défaire) et la page se relit.
          if (!r.error && !r.undo && r.laissees?.length && !r.ecrites?.length) {
            retirerSi(cle, jeton);
            montrer(r.message ?? TOUTES_AVAIENT_DECIDE, { duree: 6000 });
            router.refresh();
            return;
          }
          if (r.error || !r.undo) {
            retirerSi(cle, jeton);
            const perimee = r.error === DECIDE_ENTRE_TEMPS;
            // La page se relit seule dans ces deux cas : le message ne dit jamais « rechargez ».
            const texteErreur = r.reseau
              ? `${nomDe(ligne)} : pas enregistré (pas de réseau)`
              : perimee
                ? `${nomDe(ligne)} : cette entreprise a décidé entre-temps, la page se met à jour.`
                : `${args.geste} n'a pas pu s'enregistrer : ${r.error ?? "réessayez."}`;
            direErreur(cle, texteErreur);
            // Un message d'erreur reste au moins 8 s ; sans réseau, « Réessayer » relance le même geste.
            montrer(texteErreur, { duree: 8000, reessayer: r.reseau ? () => deciderRef.current?.(args) : undefined });
            if (r.reseau || perimee) router.refresh();
            return;
          }
          const undo = r.undo;
          majSi(cle, jeton, { pile: [{ undo, entreprises: r.entreprises ?? args.entreprises }], enCours: false, entreprises: r.entreprises ?? args.entreprises });
          const annuler = () => annulerLigne({ ligne, liste, index }, [{ undo, entreprises: r.entreprises ?? args.entreprises }], jeton);
          const avis = avisDe(r.message, args.motsAttendus);
          // Des entreprises avaient déjà décidé au moment de l'écriture (geste sans écraser) : le message le dit.
          const laissees = r.laissees?.length ? texteLaissees(MOT_GESTE[decision], noms(r.ecrites ?? []), noms(r.laissees), r.laissees.length > 1) : null;
          const juste = avis ?? (laissees ? `${nomDe(ligne)} : ${laissees}` : null) ?? args.texteApres?.(r) ?? texte;
          // Mode tour : « Garder » d'un appui ; « Changer » dans le message ouvre le panneau « pour qui ».
          const action = modeTour && decision === "garde" ? { texte: "Changer", faire: () => changerRef.current?.(cle) } : undefined;
          montrer(juste, { annuler, onFin: () => retirerSi(cle, jeton), voir: modeTour ? undefined : args.voir, action, accueil: decision === "garde" ? accueilGarder(cle) : undefined });
          args.apres?.(r);
        });
    },
    [annulerLigne, direErreur, majSi, modeTour, montrer, noms, poser, prendre, rendre, retirerSi, router],
  );
  useEffect(() => {
    deciderRef.current = decider;
  }, [decider]);

  const garderPour = useCallback(
    (ligne: LigneChantier, index: number, liste: ListeDecidable, ids: string[]) => {
      if (!ligne.projectId) return;
      const projectId = ligne.projectId;
      decider({
        ligne,
        liste,
        index,
        decision: "garde",
        entreprises: ids,
        texte: texteGarde(ligne, noms(ids)),
        // Sur une liste, « Voir » mène au chantier (rangé dans Gardé) ; sur sa propre page, inutile.
        voir: liste === "page" ? undefined : avecEntreprise(`/chantiers/${projectId}`, lienEntreprise, filtres),
        ecrire: () => garderChantier(projectId, ids, optionsGeste(ligne, ids)),
        // Sur la page du chantier, la carte « La lettre de … » dit déjà « Elle se rédige… » : le message reste court (il ne la
        // couvre pas longtemps, et ne la répète pas).
        texteApres: (r) => {
          // Une lettre se prépare (N13) : l'accueil la dit tout de suite.
          if (r.suite === "lettre_architecte" || r.suite === "lettres_architecte" || r.suite === "sans_destinataire" || r.suite === "lettres_sans_destinataire") {
            setPreparees((p) => (p.some((x) => x.projectId === projectId) ? p : [...p, { projectId, nom: nomDe(ligne) }]));
          }
          return texteGarde(ligne, noms(r.entreprises ?? ids), r.suite, liste === "page");
        },
        motsAttendus: ["Gardé"],
        geste: `Garder ${nomDe(ligne)}`,
        // La carte de l'entreprise après le geste, jamais avant (lot 4) : « Garder » reste un seul appui.
        apres: (r) => setDemandeCartes((d) => ({ ids: r.ecrites?.length ? r.ecrites : (r.entreprises ?? ids), numero: (d?.numero ?? 0) + 1, accueil: accueilGarder(ligne.cle) })),
      });
    },
    [decider, filtres, lienEntreprise, noms, optionsGeste],
  );

  /** Un seul geste à la fois par ligne : rien pendant une écriture, rien dans la demi-seconde d'un appui sur la même ligne. */
  const appuiPermis = useCallback(
    (cle: string) => {
      const maintenant = performance.now();
      if (enPlace.has(cle) || maintenant - (derniersAppuis.current.get(cle) ?? -Infinity) < ECART_APPUIS_MS) return false;
      derniersAppuis.current.set(cle, maintenant);
      return true;
    },
    [enPlace],
  );

  const garder = useCallback<Contexte["garder"]>(
    (ligne, index, liste) => {
      if (!appuiPermis(ligne.cle) || !decidable(ligne)) return;
      // « Toutes » (lot 13) : le panneau s'ouvre toujours, les entreprises notées 4 ou 5 cochées d'avance (aucune : rien n'est
      // coché, il demande pour qui) ; chacune y est écrite avec sa note. Une entreprise choisie : gardé pour elle seule.
      // Mode tour : la question vient de nommer les entreprises cochées d'avance (notées 4 ou 5) ; « Oui » garde pour elles d'un
      // appui (« Changer » dans le message) ; le panneau ne s'ouvre que si personne n'est nommé (garderSansPanneau, regle.ts).
      const ids = cochees(ligne);
      if (garderSansPanneau({ modeTour, idEntrepriseChoisie, aDesNotes: ligne.notes.length > 0, cochees: ids })) return garderPour(ligne, index, liste, ids);
      setAChanger({ mode: "garder", ligne, index, liste, coches: ids, avant: null });
    },
    [appuiPermis, cochees, garderPour, idEntrepriseChoisie, decidable, modeTour],
  );

  const choisirPourQui = useCallback<Contexte["choisirPourQui"]>(
    (ligne, index, liste) => {
      if (!appuiPermis(ligne.cle) || !decidable(ligne)) return;
      setAChanger({ mode: "garder", ligne, index, liste, coches: cochees(ligne), avant: null });
    },
    [appuiPermis, cochees, decidable],
  );

  const ecarter = useCallback<Contexte["ecarter"]>(
    (ligne, index, liste) => {
      if (enPlace.has(ligne.cle) || !decidable(ligne)) return;
      setCochesOuvertes(false);
      setAEcarter({ ligne, index, liste, vue: "raisons", coches: entreprisesDuGeste(ligne, connues, idEntrepriseChoisie, "ecarter") });
    },
    [enPlace, decidable, connues, idEntrepriseChoisie],
  );

  const plusTardPossible = useCallback((ligne: LigneChantier) => plusTardPossiblePour(ligne, jour), [jour]);

  const plusTardDirect = useCallback<Contexte["plusTard"]>(
    (ligne, index, liste) => {
      if (enPlace.has(ligne.cle) || !plusTardPossible(ligne) || !decidable(ligne)) return;
      setAEcarter({ ligne, index, liste, vue: "plus_tard", coches: entreprisesDuGeste(ligne, connues, idEntrepriseChoisie, "plus_tard") });
    },
    [enPlace, plusTardPossible, decidable, connues, idEntrepriseChoisie],
  );

  /**
   * Remet à trier : la décision montrée est défaite (tout ou rien, côté serveur). Le message dit où le chantier se trouve
   * maintenant, relu sur le serveur (Nouveau, Délai encore loin, Fermés sans décision…) ; un échec est dit sur la ligne et
   * dans le message, et la page se relit. Rien n'est gardé en mémoire après coup : l'écran montre ce que la base dit.
   */
  const remettre = useCallback(
    async (ligne: LigneChantier, reprise: Reprise) => {
      if (!ligne.projectId) return;
      const cle = ligne.cle;
      if (reprises.has(cle) || !prendre(cle)) return;
      setReprises((m) => new Set(m).add(cle));
      direErreur(cle, null);
      const projectId = ligne.projectId;
      // L'annonce : exactement ce que l'écran a montré (la décision, les lettres et offres comptées dans le panneau).
      const annonce = { decidedAt: reprise.decidedAt, decisions: reprise.decisions, pour: reprise.pour, brouillons: reprise.brouillons, messages: reprise.messages };
      const r = await remettreATrier(projectId, annonce, idEntrepriseChoisie)
        .catch(() => ({ error: RESEAU }) as const)
        .finally(() => rendre(cle));
      setReprises((m) => {
        const suite = new Set(m);
        suite.delete(cle);
        return suite;
      });
      if ("error" in r) {
        const texte = `${nomDe(ligne)} n'a pas été remis à trier : ${r.error}`;
        direErreur(cle, texte);
        montrer(texte, refusDuDepot(r.error) ? { voir: lienDuDepot(ligne), duree: 8000 } : undefined);
      } else {
        montrer(texteApresReprise(nomDe(ligne), r));
      }
      router.refresh();
    },
    [direErreur, idEntrepriseChoisie, montrer, prendre, rendre, reprises, router],
  );

  const reprendre = useCallback<Contexte["reprendre"]>(
    (ligne, reprise) => {
      // Toujours la même confirmation, partout (liste, page d'un chantier) : le panneau dit ce qui sera supprimé ou effacé, ou
      // seulement que la décision est oubliée.
      setAReprendre({ ligne, reprise });
    },
    [],
  );

  const changer = useCallback<Contexte["changer"]>(
    (cle) => {
      const p = enPlace.get(cle);
      if (!p || p.enCours || p.pile.length === 0) return;
      // Figé dès l'ouverture : la décision en place (sa pile, ses entreprises). La ligne est épinglée et le message en pause
      // « panneau » : ni l'une ni l'autre ne partent tant que le panneau est ouvert (sans le plafond de 10 s, qui ne vaut que
      // pour le pointeur et le clavier).
      setAChanger({ mode: "changer", ligne: p.ligne, index: p.index, liste: p.liste, coches: p.entreprises, avant: { entreprises: p.entreprises, pile: p.pile, jeton: p.jeton } });
      majSi(cle, p.jeton, { epinglee: true });
      pauseMessage(true, "panneau");
    },
    [enPlace, majSi, pauseMessage],
  );

  useEffect(() => {
    changerRef.current = changer;
  }, [changer]);

  // Le composant disparaît panneau « Changer » ouvert (changement de page, d'entreprise) : la pause « panneau » est relâchée,
  // pour que le message ne reste jamais bloqué.
  useEffect(() => () => pauseMessage(false, "panneau"), [pauseMessage]);

  /** Le panneau « Changer » se ferme : la ligne n'est plus épinglée (elle part si son message a fini), le message repart. */
  const lacherChangement = useCallback(
    (ch: NonNullable<typeof aChanger>, confirme: boolean) => {
      pauseMessage(false, "panneau");
      if (!ch.avant) return;
      const { jeton } = ch.avant;
      const cle = ch.ligne.cle;
      setEnPlace((m) => {
        const p = m.get(cle);
        if (!p || p.jeton !== jeton) return m;
        if (p.aRetirer && !confirme) {
          const suite = new Map<string, EnPlace>();
          for (const [k, v] of m) if (k !== cle) suite.set(k, v.liste === p.liste && v.index > p.index ? { ...v, index: v.index - 1 } : v);
          return suite;
        }
        return new Map(m).set(cle, { ...p, epinglee: false, aRetirer: false });
      });
    },
    [pauseMessage],
  );

  /**
   * « Changer » confirmé, à partir de ce qui a été figé à l'ouverture (jamais relu au moment de confirmer). La ligne reste
   * « Gardé » pendant tout le changement, sans ✕ ni ✓.
   * - Appel d'offres : une seule écriture ; la pile grandit (« Annuler » défait tout, jusqu'à « à trier »).
   * - Mise à l'enquête : toute la pile est défaite, puis garder pour les nouvelles entreprises (aucune action existante ne
   *   change les entreprises d'un message commun pendant sa rédaction) ; la pile repart du nouveau « Garder ».
   * - Échec : la ligne revient dans son état d'avant (gardée pour les entreprises d'avant), avec son « Annuler » ; ou, si la
   *   décision d'avant a déjà été défaite, le message dit que le chantier est de nouveau à trier.
   */
  function confirmerChangement() {
    const ch = aChanger;
    if (!ch || ch.coches.length === 0 || !ch.ligne.projectId) return;
    setAChanger(null);
    lacherChangement(ch, true);
    const { ligne, index, liste, coches } = ch;
    if (ch.mode === "garder") return garderPour(ligne, index, liste, coches);
    const plan = planChangement(ch.avant?.pile, ligne.sorte);
    if (plan === "deja_range" || !ch.avant) {
      montrer(`${nomDe(ligne)} : ce chantier a déjà été rangé ; ouvrez sa fiche pour changer les entreprises.`);
      router.refresh();
      return;
    }
    const avant = ch.avant;
    // L'heure du premier « Garder » de la ligne : « Annuler » après ce changement défait aussi les lettres gardées depuis.
    const premier = avant.pile[0]?.undo;
    const lettresDepuis = premier?.lettresDepuis ?? premier?.writtenAt;
    const adopte = (u: TriageUndo): TriageUndo => (lettresDepuis ? { ...u, lettresDepuis } : u);
    const projectId = ligne.projectId!;
    const cle = ligne.cle;
    if (!prendre(cle)) return;
    const place = { ligne, liste, index };
    const jeton = ++jetons.current;
    direErreur(cle, null);
    poser({ ...place, decision: "garde", entreprises: coches, pile: avant.pile, jeton, enCours: true });
    let avantDefaite = false;
    const promesse: Promise<Resultat> = (
      plan === "un_temps"
        ? garderChantier(projectId, coches, { sansEcraser: false })
        : (async (): Promise<Resultat> => {
            // Les entreprises qui restent cochées gardent leur lettre : elle n'est ni supprimée ni rédigée une seconde fois.
            const defait = await annulerPile(avant.pile, (u) => undoDecision(u, { garderLettresDe: coches }));
            if (defait.etat !== "a_trier") return { error: defait.erreur };
            avantDefaite = true;
            // La pile du patron est défaite : le nouveau « Garder » part sans écraser. Une entreprise décidée entre-temps par un
            // collègue (ou remise à sa décision d'avant par l'annulation) est laissée, et le message le dit.
            const garde = await garderChantier(projectId, coches, { sansEcraser: true }).catch((): Resultat => ({ error: RESEAU, reseau: true }));
            // Le nouveau « Garder » n'a pas tenu : les lettres gardées pour lui n'ont plus de décision, elles sont défaites (le
            // serveur ne touche qu'aux entreprises qui ne sont plus gardées : une réponse perdue après une écriture réussie ne
            // retire rien).
            if (garde.error || !garde.undo) {
              const aNettoyer = lettresANettoyer("deux_temps", avantDefaite, coches);
              if (aNettoyer.length > 0) await defaireLettresGardees(projectId, avant.pile.map((p) => p.undo), aNettoyer).catch(() => undefined);
            }
            return garde;
          })()
    )
      .catch((): Resultat => ({ error: RESEAU, reseau: true }))
      .finally(() => rendre(cle));
    let annule = false;
    const annuler = async () => {
      annule = true;
      const r = await promesse;
      if (!r.error && r.undo) return annulerLigne(place, pileApresChangement(avant.pile, plan, adopte(r.undo), coches), jeton);
      // Le changement n'a pas eu lieu : défaire ce qui tient encore (la décision d'avant), ou rien (déjà à trier).
      if (etatApresEchec(plan, avantDefaite) === "a_trier") {
        retirerSi(cle, jeton);
        return undefined;
      }
      return annulerLigne(place, avant.pile, jeton);
    };
    const options = {
      annuler,
      accueil: accueilGarder(cle),
      onFin: () => retirerSi(cle, jeton),
      voir: liste === "page" ? undefined : avecEntreprise(`/chantiers/${projectId}`, lienEntreprise, filtres),
    };
    // Aucun message avant la réponse : la ligne dit « Enregistrement… » pendant l'écriture.
    void promesse.then((r) => {
      if (annule) return;
      // Toutes les entreprises cochées avaient décidé entre-temps : rien n'a été gardé à nouveau, le chantier est à trier pour
      // personne d'autre que ce que ces décisions disent ; le message le dit, et la page se relit.
      if (!r.error && !r.undo && r.laissees?.length && !r.ecrites?.length) {
        retirerSi(cle, jeton);
        montrer(`${nomDe(ligne)} : la décision d'avant a été défaite ; ${texteLaissees("Gardé", "", noms(r.laissees), r.laissees.length > 1)?.replace(/^Rien n'a changé : /, "") ?? ""}, rien n'a été gardé à nouveau.`);
        router.refresh();
        return;
      }
      if (!r.error && r.undo) {
        majSi(cle, jeton, { pile: pileApresChangement(avant.pile, plan, adopte(r.undo), coches), enCours: false });
        const laissees = r.laissees?.length ? texteLaissees("Gardé", noms(r.ecrites ?? []), noms(r.laissees), r.laissees.length > 1) : null;
        const apres = laissees ? `${nomDe(ligne)} : ${laissees}` : texteGarde(ligne, noms(coches), r.suite);
        montrer(apres, options);
        return;
      }
      const erreur = r.error ?? "Enregistrement impossible : réessayez.";
      if (r.reseau) router.refresh();
      if (etatApresEchec(plan, avantDefaite) === "a_trier") {
        retirerSi(cle, jeton);
        montrer(`${nomDe(ligne)} : la décision d'avant a été défaite, mais le chantier n'a pas pu être gardé à nouveau (${erreur}) : il est de nouveau à trier.`);
        return;
      }
      // La décision d'avant tient : la ligne revient telle qu'elle était, avec son « Annuler ».
      const j = ++jetons.current;
      poser({ ...place, decision: "garde", entreprises: avant.entreprises, pile: avant.pile, jeton: j, enCours: false });
      montrer(`${nomDe(ligne)} : le changement n'a pas pu s'enregistrer (${erreur}). La décision d'avant tient, pour ${noms(avant.entreprises)}.`, {
        annuler: () => annulerLigne(place, avant.pile, j),
        accueil: accueilGarder(cle),
        onFin: () => retirerSi(cle, j),
      });
    });
  }

  function ecarterPour(raison: TriageReason) {
    if (!aEcarter?.ligne.projectId) return;
    const { ligne, index, liste } = aEcarter;
    const projectId = ligne.projectId!;
    const court = raisonCourte(raison);
    // L'entreprise choisie seule, sinon les entreprises cochées dans le panneau, parmi celles encore à décider (regle.ts).
    const libresIci = entreprisesDuGeste(ligne, connues, idEntrepriseChoisie, "ecarter");
    const ids = aEcarter.coches.filter((id) => libresIci.includes(id));
    setAEcarter(null);
    // Plus personne à décider (une autre décision vient de passer) : aucun geste.
    if (ids.length === 0) return;
    decider({
      ligne,
      liste,
      index,
      decision: "ecarte",
      entreprises: ids,
      texte: `${nomDe(ligne)} écarté ${pourMessage(entrepriseChoisie ?? (ids.length < connues.size ? noms(ids) : null), connues.size)}${court ? ` : ${court}` : ""}`,
      ecrire: () => discardProject(projectId, raison, null, ids, optionsGeste(ligne, ids)),
      motsAttendus: ["Écarté"],
      geste: `Écarter ${nomDe(ligne)}`,
    });
  }

  function plusTard(choix: { until?: string; permit?: boolean }, quand: string) {
    if (!aEcarter?.ligne.projectId) return;
    const { ligne, index, liste } = aEcarter;
    const projectId = ligne.projectId!;
    const libresIci = entreprisesDuGeste(ligne, connues, idEntrepriseChoisie, "plus_tard");
    const ids = aEcarter.coches.filter((id) => libresIci.includes(id));
    setAEcarter(null);
    if (ids.length === 0) return;
    decider({
      ligne,
      liste,
      index,
      decision: "plus_tard",
      entreprises: ids,
      texte: `${nomDe(ligne)} : à revoir ${quand}, ${pourMessage(entrepriseChoisie ?? (ids.length < connues.size ? noms(ids) : null), connues.size)}`,
      ecrire: () => snoozeProject(projectId, choix, ids, optionsGeste(ligne, ids)),
      motsAttendus: ["Plus tard"],
      geste: `Plus tard pour ${nomDe(ligne)}`,
    });
  }

  async function confirmerNePasEnvoyer() {
    if (!devis?.quoteId) return;
    const quoteId = devis.quoteId;
    const qui = nomClient(devis.client);
    setEnCours(true);
    const r = await dismissReadyQuote(quoteId).catch(
      () => ({ error: "La réponse n'est pas arrivée : la page se relit." }) as { error: string; avant?: { outcome: string | null; date: string | null } },
    );
    setEnCours(false);
    setDevis(null);
    if (r.error) {
      router.refresh();
      return montrer(`${qui ? `Devis de ${qui}` : "Devis"} : ${r.error}`);
    }
    const avant = r.avant ?? { outcome: null, date: null };
    montrer(qui ? `Devis de ${qui} : ne sera pas envoyé` : "Devis : ne sera pas envoyé", {
      annuler: async () => {
        const res = await undoDismissReadyQuote(quoteId, avant.outcome, avant.date);
        if (res.error) return res;
      },
    });
  }

  // Les envois en suspens : ceux de la page, puis ceux qui arrivent après elle (ils les remplacent).
  const [envoisRecus, recevoirEnvoisEnSuspens] = useState<Readonly<Record<string, "en_cours" | "non_confirme">> | null>(null);

  const valeur = useMemo<Contexte>(
    () => ({
      affichees,
      garder,
      choisirPourQui,
      ecarter,
      plusTard: plusTardDirect,
      plusTardPossible,
      changer,
      etatDe: (cle) => enPlace.get(cle) ?? null,
      tenues: new Set(enPlace.keys()),
      recevoirEnvoisEnSuspens,
      reprendre,
      reprise: (cle) => (reprises.has(cle) ? "en_cours" : null),
      nePasEnvoyer: (ligne) => setDevis(ligne),
      noms,
      nomsLigne,
      cochees,
      decidable,
      idChoisie: idEntrepriseChoisie,
      erreurDe: (cle) => erreurs.get(cle) ?? null,
      lettresQuiSePreparent: preparees,
      annulees,
    }),
    [affichees, garder, choisirPourQui, ecarter, plusTardDirect, plusTardPossible, changer, enPlace, reprendre, reprises, noms, nomsLigne, cochees, decidable, idEntrepriseChoisie, erreurs, preparees, annulees],
  );

  // Un panneau « Changer » ouvert ne retient jamais son message plus de dix minutes : passé ce temps, il se ferme, le message
  // repart et son « Annuler » expire (le nettoyage des lettres rédigées après un « Garder » ne remonte que deux heures).
  useEffect(() => {
    if (!aChanger) return;
    const ouvert = aChanger;
    const t = setTimeout(() => {
      lacherChangement(ouvert, false);
      setAChanger((a) => (a === ouvert ? null : a));
    }, CHANGER_MAX_MS);
    return () => clearTimeout(t);
  }, [aChanger, lacherChangement]);

  // Le panneau « pour qui » d'un « Garder » : pour un appel d'offres, les mots du bouton (« Préparer l'offre pour … »).
  const motsGarder = motsDuPanneauGarder({
    appelDOffres: aChanger?.ligne.sorte === "appel_offres",
    lieu: aChanger ? nomDe(aChanger.ligne) : null,
    coches: aChanger && aChanger.coches.length > 0 ? noms(aChanger.coches) : null,
  });
  const l = aEcarter?.ligne;
  const permis = l ? permisVaud(l) : false;
  const dates = l ? datesPlusTard(l, jour) : [];
  const plusTardPossibleIci = dates.length > 0 || permis;
  const avisPartage = avisPortee(entrepriseChoisie);
  // Le nom complet de l'entreprise choisie (« FS Sanitaire et Chauffage »), à défaut son nom court.
  const nomComplet = (id: string | null) => (id ? (parId.get(id)?.nom ?? parId.get(id)?.court ?? null) : null);
  const nomChoisi = nomComplet(idEntrepriseChoisie) ?? entrepriseChoisie;
  /**
   * Pour qui vaut l'écart ou le report : l'entreprise choisie ; en « Toutes », les entreprises cochées dans le panneau
   * (pourLesCochees : « Pour les 5 entreprises, Charpente (5/5) comprise », « Pour vos 5 entreprises », ou leurs noms).
   */
  const pourQuiEcart = entrepriseChoisie ? pourQui(nomChoisi) : pourLesCochees({
        notes: l?.notes ?? [],
        coches: aEcarter?.coches ?? [],
        total: entreprises.length,
        nom: (id) => parId.get(id)?.court ?? null,
        noms,
      });
  // « Pour FS Sanitaire et Chauffage » ou « Pour tout le groupe » : la portée vraie du geste, en tête du panneau ; le titre du
  // chantier suit, sur deux lignes au plus.
  const titreEcarte = l ? titreAffiche(l) : null;
  /** Ce que dit le panneau « Remettre à trier » de sa portée : celle que le serveur a lue pour l'écran (reprise.pour). */
  const porteeReprise = (r: Reprise) => (r.pour ? ` Pour ${nomComplet(r.pour) ?? "cette entreprise"} seulement : le chantier reste tel quel pour les autres.` : entreprises.length > 1 ? ` Pour vos ${entreprises.length} entreprises.` : "");

  return (
    <Contexte value={valeur}>
      {children}
      <CartesAuGarder demande={demandeCartes} fermer={fermerCartes} />
      <p role="status" aria-live="polite" className="sr-only">
        {annonce ? <span key={annonce.n}>{annonce.texte}</span> : null}
      </p>

      <Panneau
        ouvert={Boolean(aEcarter && aEcarter.vue === "raisons")}
        onFermer={() => setAEcarter(null)}
        // Le même panneau partout (le tour, la liste, la page d'un chantier) : le geste porte son mot, « Écarter ».
        titre={l ? `Écarter ${nomDe(l)} : pourquoi ?` : "Écarter : pourquoi ?"}
        intro={
          <>
            {/* Une seule phrase vraie : pour qui vaut l'écart (l'entreprise choisie seule, sinon les cochées). */}
            <span className="block font-semibold text-encre">{pourQuiEcart}</span>
            {/* Le chantier, en texte normal : la portée, en gras, se lit seule d'abord. */}
            {titreEcarte && <span className="mt-0.5 line-clamp-2 block text-encre">{titreEcarte}</span>}
            <span className="block">{`La raison aide à mieux trier les prochains.${avisPartage}`}</span>
          </>
        }
      >
        {/* « Toutes » : « pour qui » replié derrière « Modifier pour qui » (les entreprises encore à décider, avec leur note,
            cochées d'avance et décochables) ; la phrase en gras dit déjà pour qui, et nomme celle notée 4 ou 5. Partout comme le
            tour (ergonome, contrôle d'ensemble, G1) : les raisons se voient tout de suite, même à 375 × 667. */}
        {!entrepriseChoisie && l && cochesOuvertes && <CochesEcart ligne={l} coches={aEcarter?.coches ?? []} libres={entreprisesDuGeste(l, connues, null, "ecarter")} entreprises={entreprises} basculer={(id) => setAEcarter((a) => (a ? { ...a, coches: a.coches.includes(id) ? a.coches.filter((x) => x !== id) : [...a.coches, id] } : a))} />}
        {!entrepriseChoisie && l && !cochesOuvertes && entreprisesDuGeste(l, connues, null, "ecarter").length > 1 && (
          <button type="button" onClick={() => setCochesOuvertes(true)} className="mb-2 inline-flex min-h-11 items-center px-1.5 text-second font-bold text-action-texte underline underline-offset-4">
            Modifier pour qui
          </button>
        )}
        <p className="px-1.5 pb-1 text-second font-semibold text-encre-2">Pourquoi l&apos;écarter ?</p>
        {/* Les raisons sur deux colonnes, partout : à 360 × 640, toutes se voient sans défiler (ergonome 2, N9). */}
        <div className="grid grid-cols-2 gap-2">
          {RAISONS.filter((r) => !r.offreSeulement || l?.sorte === "appel_offres").map((r) => (
            <Option key={r.value} titre={r.label} className="px-3 leading-tight" disabled={(aEcarter?.coches.length ?? 0) === 0} onClick={() => ecarterPour(r.value)} />
          ))}
        </div>
        {/* Le revoir plus tard au lieu de l'écarter : sous les raisons (la ligne d'une liste n'a que ✕ et ✓). Le tour et la page
            d'un chantier ont leur propre bouton, sous le pouce : il n'est pas répété ici. */}
        {plusTardPossibleIci && !modeTour && aEcarter?.liste !== "page" && (
          <Bouton variante="secondaire" large icone={History} className="mt-3" disabled={(aEcarter?.coches.length ?? 0) === 0} onClick={() => setAEcarter((a) => (a ? { ...a, vue: "plus_tard" } : a))}>
            Plus tard
          </Bouton>
        )}
      </Panneau>

      <Panneau
        ouvert={Boolean(aEcarter && aEcarter.vue === "plus_tard")}
        onFermer={() => setAEcarter(null)}
        titre={l ? `Plus tard : revoir ${nomDe(l)} quand ?` : "Plus tard : revoir quand ?"}
        intro={`${pourQuiEcart} : il revient dans « À trier » ce jour-là.${avisPartage}`}
      >
        <div className="flex flex-col gap-1">
          {dates.map((d) => (
            <Option
              key={d.titre}
              icone={CalendarClock}
              titre={d.titre}
              detail={majuscule(jourLong(d.until) ?? "")}
              onClick={() => plusTard({ until: d.until }, `le ${jourLong(d.until)}`)}
            />
          ))}
          {permis && <Option icone={CalendarClock} titre="Quand le permis est délivré" detail="Il revient dans la liste quand le permis sort." onClick={() => plusTard({ permit: true }, "au permis délivré")} />}
        </div>
      </Panneau>

      <Panneau
        ouvert={Boolean(aChanger)}
        // Règle 6 du message : « Changer » découle du « Garder » de cette ligne, il accueille son message et son « Annuler ».
        accueille={aChanger?.mode === "changer" ? accueilGarder(aChanger.ligne.cle) : undefined}
        onFermer={() => {
          if (aChanger) lacherChangement(aChanger, false);
          setAChanger(null);
        }}
        titre={motsGarder.titre}
        intro={introGarder(aChanger)}
      >
        <div className="flex flex-col gap-1">
          {/* Les mieux notées d'abord, chacune avec sa note (lot 13). */}
          {entreprisesParNote(entreprises, aChanger?.ligne).map((e) => {
            const coche = Boolean(aChanger?.coches.includes(e.id));
            const raison = raisonDe(aChanger?.ligne, e.id, envoisRecus ?? envoisEnSuspens);
            return (
              <OptionCase
                key={e.id}
                icone={iconeDuMetier(e.material)}
                titre={e.court}
                detail={raison.texte}
                // Une entreprise qui a déjà écrit pour ce chantier ne se coche pas (keepProject ne lui fait pas écrire deux fois).
                disabled={raison.bloquee && !coche}
                coche={coche}
                onBasculer={() => setAChanger((a) => (a ? { ...a, coches: coche ? a.coches.filter((id) => id !== e.id) : [...a.coches, e.id] } : a))}
              />
            );
          })}
        </div>
        <Bouton large className="mt-4" disabled={!aChanger || aChanger.coches.length === 0} onClick={() => confirmerChangement()}>
          {motsGarder.bouton}
        </Bouton>
      </Panneau>

      <Panneau
        ouvert={Boolean(aReprendre)}
        onFermer={() => setAReprendre(null)}
        titre={aReprendre ? `Remettre ${nomDe(aReprendre.ligne)} à trier ?` : "Remettre à trier ?"}
        intro={
          aReprendre
            ? `${texteConfirmation(aReprendre.reprise) ?? "On oublie la décision : le chantier revient à trier."}${porteeReprise(aReprendre.reprise)}`
            : undefined
        }
      >
        <Bouton
          large
          variante="secondaire"
          icone={RotateCcw}
          onClick={() => {
            const a = aReprendre;
            setAReprendre(null);
            if (a) void remettre(a.ligne, a.reprise);
          }}
        >
          {aReprendre && texteSuppression(aReprendre.reprise) ? "Supprimer et remettre à trier" : "Remettre à trier"}
        </Bouton>
        <Bouton large variante="discret" className="mt-2" onClick={() => setAReprendre(null)}>
          {aReprendre?.ligne.etape === "garde" ? "Non, le garder" : "Non, ne rien changer"}
        </Bouton>
      </Panneau>

      <Panneau
        ouvert={Boolean(devis)}
        onFermer={() => setDevis(null)}
        verrouille={enCours}
        titre={devis && nomClient(devis.client) ? `Ne pas envoyer le devis de ${nomClient(devis.client)} ?` : "Ne pas envoyer ce devis ?"}
        intro="Il ne sera plus proposé chaque matin et ne comptera pas dans le suivi. Vous pourrez toujours l'envoyer plus tard depuis sa fiche."
      >
        <Bouton large icone={FileX} enCours={enCours} onClick={() => void confirmerNePasEnvoyer()}>
          Ne pas l&apos;envoyer
        </Bouton>
      </Panneau>
    </Contexte>
  );
}


/** Le nom du panneau qui accueille le message d'un « Garder » (règle 6 du message) : « Changer » de cette ligne, et la carte de l'entreprise ouverte par ce geste. */
export const accueilGarder = (cle: string) => `garder:${cle}`;

/** Un panneau « Changer » ouvert se ferme au bout de dix minutes (son message et son « Annuler » expirent). */
export const CHANGER_MAX_MS = 10 * 60_000;

/** Le mot du geste dans le message d'un geste sans écraser. */
const MOT_GESTE: Record<Decision, "Gardé" | "Écarté" | "Plus tard"> = { garde: "Gardé", ecarte: "Écarté", plus_tard: "Plus tard" };

/**
 * Le message d'un « Garder », avec ce qui se passe ensuite (M3) : un appel d'offres attend son offre ; une mise à l'enquête
 * lance la rédaction de la lettre à l'architecte (keepProject crée la lettre et la fait rédiger).
 */
function texteGarde(ligne: LigneChantier, noms: string, suite?: SuiteGarde | null, surSaPage = false) {
  // Avant la réponse du serveur, seul l'appel d'offres a une suite sûre (« L'offre est à préparer ») ; pour une mise à
  // l'enquête, la suite (lettre qui se prépare, déjà là, déjà écrite, rédaction en échec…) se dit quand la réponse arrive.
  // Sur sa propre page, une lettre qui se prépare se voit dans la carte de la lettre : le message ne le redit pas.
  const seVoit = surSaPage && (suite === "lettre_architecte" || suite === "lettres_architecte");
  const apres = seVoit ? null : texteSuiteGarde(suite ?? (ligne.sorte === "appel_offres" ? "offre" : null));
  return `${nomDe(ligne)} gardé${noms ? ` pour ${noms}` : ""}.${apres ? ` ${apres}` : ""}`;
}

/** La phrase du panneau « Garder pour » : ce qui est coché d'avance, et pourquoi (lot 13 : les notes 4 et 5). */
function introGarder(a: { mode: "changer" | "garder"; ligne: LigneChantier; coches: string[]; avant: unknown } | null): string {
  // Un appel d'offres : une offre par entreprise, pas une lettre.
  const lettre = a?.ligne.sorte === "appel_offres" ? "Chacune préparera sa propre offre, à son nom." : "Chacune aura sa propre lettre, à son nom.";
  if (!a || a.mode === "changer" || a.ligne.notes.length === 0) return `Cochez les entreprises qui gardent ce chantier : ${lettre.charAt(0).toLowerCase()}${lettre.slice(1)}`;
  return a.coches.length > 0
    ? `Les entreprises notées 4 ou 5 sont cochées. ${lettre}`
    : `Aucune entreprise n'est notée 4 ou 5 pour ce chantier : choisissez pour qui le garder. ${lettre}`;
}


/** Les entreprises encore à décider d'un écart ou d'un report en « Toutes », avec leur note, à cocher. */
function CochesEcart({
  ligne,
  coches,
  libres,
  entreprises,
  basculer,
}: {
  ligne: LigneChantier;
  coches: readonly string[];
  libres: readonly string[];
  entreprises: readonly EntrepriseCourte[];
  basculer: (id: string) => void;
}) {
  if (libres.length <= 1) return null;
  return (
    <div className="mb-3 flex flex-col gap-1">
      {entreprisesParNote(
        entreprises.filter((e) => libres.includes(e.id)),
        ligne,
      ).map((e) => {
        const note = ligne.notes.find((n) => n.entreprise === e.id);
        return (
          <OptionCase
            key={e.id}
            icone={iconeDuMetier(e.material)}
            titre={e.court}
            detail={note ? (note.note === null ? "Pas encore notée" : `Note ${note.note}/5`) : undefined}
            coche={coches.includes(e.id)}
            onBasculer={() => basculer(e.id)}
          />
        );
      })}
    </div>
  );
}

/**
 * Le refus d'un geste parce qu'une offre est déposée (« …retirez d'abord le dépôt », ou, son résultat noté, « …effacez d'abord
 * le résultat, puis retirez le dépôt »), dit par la base ou l'action : la même règle que la page du chantier.
 */
export function refusDuDepot(erreur: string | null | undefined): boolean {
  return typeof erreur === "string" && /retirez (d'abord )?le dépôt/.test(erreur);
}

/** Où retirer le dépôt : l'offre de la seule entreprise du chantier, sinon la page du chantier (qui mène à chaque offre). */
function lienDuDepot(ligne: LigneChantier): string | undefined {
  if (!ligne.projectId) return undefined;
  return ligne.entreprises.length === 1 ? `/chantiers/${ligne.projectId}/offre/${ligne.entreprises[0]}` : `/chantiers/${ligne.projectId}`;
}
