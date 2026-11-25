"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { annulerLaProposition, appliquerLaProposition, donnerUneConsigne, fermerLaReponse, lireLaConsigne, revenirAvantLaConsigne, type ResultatConsigne } from "@/app/(app)/_devis/consigne-actions";
import { auReseau } from "@/lib/au-reseau";
import { useMessage } from "@/kit/message";
import { useDicteeMuette } from "@/kit/parler";
import { CHANGEMENTS_DEJA_APPLIQUES, TOUT_LE_DEVIS, type Portee } from "@/quotes/consigne";
import type { DemandeDonnee, EtatConsigne } from "@/quotes/consigne-serveur";
import {
  aEnvoyer,
  attendQuelqueChose,
  avisDeLEntree,
  carteDuHaut,
  CHOIX_VIDE,
  delaiDeRelecture,
  demandeAReecrire,
  designationVisee,
  DEVIS_PAS_RELU,
  DEVIS_RELU_ENCORE_CHANGE,
  DEVIS_SE_RELIT,
  entreeDeLaReecriture,
  etatDeLaRelecture,
  messageApresApplication,
  offreToutLeDevis,
  phaseDeLaConsigne,
  porteeDeLEtat,
  positionsDeLaPage,
  posteToujoursEnPlace,
  RELECTURE_DU_DEVIS_MS,
  refusAvantLaDemande,
  refusDeLaReponse,
  suiteDeLaRelecture,
  suiteDuRefus,
  vueDeLaDemande,
  vueDeLEtat,
  type Choix,
  type Phase,
} from "./consigne-ecran";
import type { EtatEnregistrement } from "./enregistreur";
import type { Executer } from "./pour-ce-devis";
import type { PosteServeur } from "./types";

// « Modifier avec l'IA » : l'état de la demande sur l'écran du devis et ses gestes (les actions du serveur,
// src/app/(app)/_devis/consigne-actions.ts). Ce qui se montre est dans consigne-vue.tsx, la logique pure dans consigne-ecran.ts.

/** Ordinateur large (1280 px, « xl ») : la colonne de droite existe. Au rendu du serveur : non. */
export function useEcranLarge(): boolean {
  return useSyncExternalStore(
    (rappel) => {
      const m = window.matchMedia("(min-width: 1280px)");
      m.addEventListener("change", rappel);
      return () => m.removeEventListener("change", rappel);
    },
    () => window.matchMedia("(min-width: 1280px)").matches,
    () => false,
  );
}

/** Ce que porte chaque état d'une demande (la tâche, le texte, la portée, le poste visé), pour passer d'un état à l'autre. */
function demandeDe(e: Exclude<EtatConsigne, { etat: "aucune" }>): DemandeDonnee {
  return { jobId: e.jobId, consigne: e.consigne, portee: e.portee, posteVise: e.posteVise, depart: e.depart ?? null, intention: e.intention ?? null };
}

/** La vue d'une entrée touchée (« ajout » : l'entrée « Ajouter avec l'IA », qui envoie tout le devis, aEnvoyer). */
function porteeDeLEntree(e: Entree): Portee {
  return e.sorte === "poste" ? { sorte: "poste", rang: e.rang } : e.sorte === "ajout" ? { sorte: "ajout" } : TOUT_LE_DEVIS;
}

/**
 * Une demande refusée pour une version dépassée, qui attend que la page ait relu le devis : le geste à refaire, son texte (la
 * demande ou la réponse), la version refusée et l'instant du refus.
 */
type Relance = { geste: "lancer" | "repondre" | "refaire" | "toutLeDevis"; texte: string; versionRefusee: number; depuis: number };

export type DependancesConsigne = {
  quoteId: string;
  /** L'état lu par la page (lireLaConsigneDuDevis : deux lectures de tables). */
  initiale: EtatConsigne;
  /** Les postes lus par la page : ceux de la proposition tant que le devis n'a pas changé (le total de la sélection). */
  postes: PosteServeur[];
  /** La version que l'écran a enregistrée (enr.version). */
  version: () => number;
  /**
   * La même, lue au rendu : elle change au rendu qui suit la relecture de la page (les postes relus sont alors posés), ce qui
   * relance une demande refusée pour une version dépassée.
   */
  versionEcran: number;
  /**
   * Tout enregistrer d'abord, puis le geste (la règle des autres actions de l'écran) ; sinon `refus`, avec l'état de
   * l'enregistrement (un conflit, un poste à corriger…), pour le dire dans le panneau.
   */
  apresEnregistrement: (geste: () => void, refus?: (e: EtatEnregistrement) => void) => void;
  /** Une action qui écrit le devis : chez le client, « Corriger, puis le renvoyer » d'abord (aConfirmer). */
  executer: Executer;
  /** La page relue après une écriture (router.refresh). */
  relire: () => void;
  /** La correction d'un devis chez le client a déjà été acceptée sur cette page. */
  correction: () => boolean;
  /** Le rang d'un poste dans la version enregistrée (null : poste neuf, pas encore enregistré). */
  rangDuPoste: (cle: string) => number | null;
  /** La désignation d'un poste par son rang dans la version enregistrée. */
  designationAuRang: (rang: number) => string | null;
  /** La clé à l'écran du poste de ce rang dans la version enregistrée (null : aucun). */
  cleAuRang: (rang: number) => string | null;
  /** Au téléphone et sur un ordinateur moyen, la demande vit dans un panneau ; sur ordinateur large, dans la colonne de droite. */
  large: boolean;
};

/** L'entrée touchée : la portée, et pour un poste, sa clé à l'écran (son rang se relit après l'enregistrement). */
export type Entree = { sorte: "devis" } | { sorte: "ajout" } | { sorte: "poste"; cle: string; rang: number; designation: string };

/**
 * L'état de la demande à l'IA sur cet écran : lu par la page, relu à un rythme calme pendant que l'IA travaille
 * (delaiDeRelecture), et changé par les gestes. Rien d'autre n'est lu à l'ouverture de l'écran.
 */
export function useConsigne(d: DependancesConsigne) {
  const montrer = useMessage();
  const dicteeMuette = useDicteeMuette();
  const [etat, setEtat] = useState<EtatConsigne>(d.initiale);
  const [initialeVue, setInitialeVue] = useState(d.initiale);
  const lancement = useRef(false);
  // La page relue (après « Appliquer », un autre geste) : son état fait foi, sauf pendant le lancement d'une demande.
  if (d.initiale !== initialeVue) {
    setInitialeVue(d.initiale);
    if (!lancement.current) setEtat(d.initiale);
  }
  const [ouvert, setOuvert] = useState(false);
  const [nouvelle, setNouvelle] = useState(false);
  const [entree, setEntree] = useState<Entree>({ sorte: "devis" });
  const [texte, setTexte] = useState("");
  const [reponse, setReponse] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [choixPar, setChoixPar] = useState<{ jobId: string; choix: Choix } | null>(null);
  // Une entrée touchée pendant qu'une autre demande attend : la phrase en tête du panneau, pour cette demande-là seulement.
  const [avisPar, setAvisPar] = useState<{ jobId: string; voulue: Portee } | null>(null);
  // Une demande refusée pour une version dépassée : elle repart quand la page a relu le devis (une seule fois).
  const [relance, setRelance] = useState<Relance | null>(null);
  const [enCours, demarrer] = useTransition();
  // Relire l'état : la date où le panneau a été fermé pendant le travail, et un compteur pour relancer la relecture.
  const fermeLe = useRef<number | null>(null);
  const ouvertRef = useRef(false);
  const [relancer, setRelancer] = useState(0);
  const vuLe = useRef(new Map<string, number>());

  useEffect(() => {
    ouvertRef.current = ouvert;
  }, [ouvert]);

  const jobId = etat.etat === "aucune" ? null : etat.jobId;
  const choix = choixPar && choixPar.jobId === jobId ? choixPar.choix : CHOIX_VIDE;
  const setChoix = (f: (c: Choix) => Choix) => {
    if (jobId) setChoixPar((avant) => ({ jobId, choix: f(avant && avant.jobId === jobId ? avant.choix : CHOIX_VIDE) }));
  };

  // Pendant que l'IA travaille : relire à un rythme calme, jamais onglet caché, plus du tout panneau fermé depuis longtemps.
  const enAttente = etat.etat === "en_cours" ? etat.jobId : null;
  useEffect(() => {
    if (!enAttente) return;
    if (!vuLe.current.has(enAttente)) vuLe.current.set(enAttente, Date.now());
    const debut = vuLe.current.get(enAttente)!;
    let fini = false;
    let minuteur: ReturnType<typeof setTimeout> | undefined;
    const planifier = () => {
      clearTimeout(minuteur);
      const delai = delaiDeRelecture({
        ecouleMs: Date.now() - debut,
        visible: document.visibilityState === "visible",
        fermeDepuisMs: d.large || ouvertRef.current || fermeLe.current === null ? null : Date.now() - fermeLe.current,
      });
      if (delai !== null) minuteur = setTimeout(lire, delai);
    };
    const lire = async () => {
      const r = await lireLaConsigne(d.quoteId).catch(() => null);
      if (fini) return;
      const lu = r?.consigne;
      if (lu && !(lu.etat === "en_cours" && lu.jobId === enAttente)) {
        setEtat(lu);
        if (lu.etat !== "en_cours" && !ouvertRef.current && !d.large) {
          const carte = carteDuHaut(lu);
          // Court : la carte du haut dit le reste (le message ne la répète pas).
          if (carte) montrer(lu.etat === "prete" && !lu.devisChange ? "Les changements de l'IA sont prêts." : "L'IA a répondu.", { action: { texte: "Voir", faire: () => voir() } });
        }
        return;
      }
      planifier();
    };
    const auRetour = () => {
      if (document.visibilityState !== "visible") return clearTimeout(minuteur);
      void lire();
    };
    planifier();
    document.addEventListener("visibilitychange", auRetour);
    return () => {
      fini = true;
      clearTimeout(minuteur);
      document.removeEventListener("visibilitychange", auRetour);
    };
    // voir et montrer sont relus au rendu ; la relecture ne repart que pour une autre tâche ou sur demande.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enAttente, relancer, d.quoteId, d.large]);

  // La vue de la saisie (l'entrée touchée) : ce qui part au serveur se lit par aEnvoyer (« ajout » : tout le devis).
  const porteeSaisie: Portee = porteeDeLEntree(entree);
  // Un échec ou « rien à changer » fermés deviennent « annulée » (chez le serveur) : la saisie reprend sa place.
  const phase: Phase = phaseDeLaConsigne(etat, nouvelle);
  // Ce que l'écran montre : la vue (titre, exemples, panneau ou colonne), celle de l'entrée d'où vient la demande.
  const portee: Portee = phase === "saisie" ? porteeSaisie : (vueDeLEtat(etat) ?? TOUT_LE_DEVIS);

  /**
   * Une entrée touchée : la saisie, ou ce qui attend déjà (le serveur refuse deux demandes en même temps). Une autre demande
   * qui attend : la phrase en tête le dit (avisDeLEntree), et elle est rendue, pour que l'écran sache où la montrer.
   */
  function ouvrir(e: Entree): string | null {
    const attend = attendQuelqueChose(etat);
    setNouvelle(!attend);
    if (!attend) {
      const memeEntree = e.sorte === entree.sorte && (e.sorte !== "poste" || (entree.sorte === "poste" && entree.cle === e.cle));
      if (!memeEntree) setTexte("");
      setEntree(e);
    }
    const texteAvis = avisDeLEntree(etat, porteeDeLEntree(e));
    setAvisPar(texteAvis && jobId ? { jobId, voulue: porteeDeLEntree(e) } : null);
    setErreur(null);
    fermeLe.current = null;
    setOuvert(true);
    return texteAvis;
  }

  /** La carte du haut (ou le message) touchée : ce qui attend, et la relecture repart si l'IA travaille encore. */
  function voir() {
    setNouvelle(false);
    setErreur(null);
    setAvisPar(null);
    fermeLe.current = null;
    setOuvert(true);
    setRelancer((n) => n + 1);
  }

  function fermer() {
    setOuvert(false);
    setErreur(null);
    setAvisPar(null);
    setRelance(null);
    if (etat.etat === "en_cours") fermeLe.current = Date.now();
    // Une demande sur un poste ou d'ajout, fermée sans être envoyée : la colonne de droite repart d'une demande sur tout le devis.
    if (phase === "saisie" && entree.sorte !== "devis") {
      setEntree({ sorte: "devis" });
      setTexte("");
    }
  }

  /** La demande ne part pas : le devis de cet onglet n'est pas enregistré ; la phrase et la marche à suivre dans le panneau. */
  const pasEnregistre = (e: EtatEnregistrement) => setErreur(refusAvantLaDemande(e));

  /**
   * Une demande refusée par le serveur. La version de l'écran est dépassée (le devis a été enregistré dans un autre onglet ou
   * sur un autre appareil) : la page relit le devis, puis la même demande repart d'elle-même sur la version à jour (l'effet
   * plus bas) ; refusée encore après cette relance, la phrase le dit, sans boucle. Tout le devis de cet onglet est enregistré
   * avant chaque demande (apresEnregistrement) : la relecture n'efface aucune saisie.
   */
  function apresLeRefus(r: ResultatConsigne, geste: Relance["geste"], texteEnvoye: string, versionEnvoyee: number, apresRelecture: boolean) {
    if (suiteDuRefus(r, apresRelecture) === "relire") {
      setErreur(null);
      setRelance({ geste, texte: texteEnvoye, versionRefusee: versionEnvoyee, depuis: Date.now() });
      d.relire();
      return;
    }
    if (r.versionDepassee) {
      d.relire();
      return setErreur(DEVIS_RELU_ENCORE_CHANGE);
    }
    setErreur(r.error ?? "La demande n'a pas pu partir : réessayez.");
  }

  function lancerAvec(consigne: string, porteeVoulue: Portee | null, suiteDe: string | null, apres?: () => void, apresRelecture = false) {
    const lu = consigne.trim();
    if (!lu) return setErreur(suiteDe ? "Écrivez ou dites votre réponse." : "Écrivez ou dites ce que l'IA doit changer.");
    setErreur(null);
    d.apresEnregistrement(
      () =>
        demarrer(async () => {
          // Le rang du poste relu après l'enregistrement (il a pu bouger) : un poste jamais enregistré ne se change pas avec l'IA.
          let p = porteeVoulue;
          // Une réponse à une question sur un poste : seulement si ce poste est toujours à sa place, relu après l'enregistrement
          // (un poste retiré plus haut décale les rangs : la réponse viserait le poste suivant).
          const refus = suiteDe ? refusDeLaReponse(etat, d.designationAuRang) : null;
          if (refus) return setErreur(refus);
          if (p?.sorte === "poste" && entree.sorte === "poste" && !suiteDe) {
            const rang = d.rangDuPoste(entree.cle);
            if (rang === null) return setErreur("Ce poste n'est pas encore enregistré : complétez-le d'abord.");
            p = { sorte: "poste", rang };
          }
          const version = d.version();
          // « Ajouter avec l'IA » part sur tout le devis, avec l'intention « ajout » (aEnvoyer) ; une réponse garde la portée
          // de la question (le serveur la relit).
          const envoi = p ? aEnvoyer(p) : null;
          lancement.current = true;
          const r: ResultatConsigne = await auReseau(() => donnerUneConsigne(d.quoteId, { version, consigne: lu, portee: envoi?.portee ?? null, intention: envoi?.intention ?? null, suiteDe }));
          lancement.current = false;
          if (r.error || !r.jobId) return apresLeRefus(r, suiteDe ? "repondre" : "lancer", lu, version, apresRelecture);
          // La réponse à une question garde la portée (et le poste) de la demande qui l'a posée, comme le serveur, et sa demande
          // de départ (montrée au-dessus de la réponse).
          const avant = suiteDe && etat.etat !== "aucune" ? etat : null;
          // Une question d'une tâche d'avant « ajout seulement » : la réponse part sur tout le devis, intention « ajout » (comme le serveur).
          const suite = avant ? aEnvoyer(vueDeLaDemande(avant.portee, avant.intention)) : null;
          const porteeLancee = suite ? suite.portee : (envoi?.portee ?? TOUT_LE_DEVIS);
          const intention = suite ? suite.intention : (envoi?.intention ?? null);
          const posteVise = avant ? avant.posteVise : porteeLancee.sorte === "poste" ? d.designationAuRang(porteeLancee.rang) : null;
          const depart = avant ? (avant.depart ?? avant.consigne) : null;
          setEtat({ etat: "en_cours", jobId: r.jobId, consigne: lu, portee: porteeLancee, posteVise, depart, intention, depuis: new Date().toISOString() });
          setNouvelle(false);
          fermeLe.current = null;
          apres?.();
        }),
      pasEnregistre,
    );
  }

  const lancer = (apresRelecture = false) => lancerAvec(texte, porteeSaisie, null, () => setTexte(""), apresRelecture);
  const repondreLe = (t: string, apresRelecture = false) => etat.etat === "question" && lancerAvec(t, null, etat.jobId, () => setReponse(""), apresRelecture);
  const repondre = () => repondreLe(reponse);
  /** Une réponse à toucher (un choix proposé par l'IA) : elle part comme si le patron l'avait écrite. */
  const repondreAvec = (choisi: string) => repondreLe(choisi);

  /**
   * « Refaire avec la même demande » / « Réessayer » : la même demande et la même portée (et, après une question, la même
   * question et la même demande de départ : `reprise`) ; un poste qui a bougé fait repasser par la saisie.
   */
  function refaire(apresRelecture = false) {
    if (etat.etat !== "prete" && etat.etat !== "echec") return;
    const p = etat.portee;
    if (!posteToujoursEnPlace(etat, d.designationAuRang)) {
      changerLaDemande();
      return setErreur("Le poste a changé de place ou de texte : relisez la demande, puis préparez-la de nouveau.");
    }
    const { consigne, posteVise, jobId: reprise } = etat;
    const depart = etat.depart ?? null;
    // Une ancienne demande « ajout seulement » repart sur tout le devis, avec l'intention « ajout » (l'écran n'envoie plus
    // cette portée) ; les autres, telles quelles.
    const envoi = aEnvoyer(vueDeLaDemande(p, etat.intention));
    setErreur(null);
    d.apresEnregistrement(
      () =>
        demarrer(async () => {
          const version = d.version();
          lancement.current = true;
          const r: ResultatConsigne = await auReseau(() => donnerUneConsigne(d.quoteId, { version, consigne, portee: envoi.portee, intention: envoi.intention, reprise }));
          lancement.current = false;
          if (r.error || !r.jobId) return apresLeRefus(r, "refaire", consigne, version, apresRelecture);
          setEtat({ etat: "en_cours", jobId: r.jobId, consigne, portee: envoi.portee, posteVise: envoi.portee.sorte === "poste" ? posteVise : null, depart, intention: envoi.intention, depuis: new Date().toISOString() });
          setNouvelle(false);
        }),
      pasEnregistre,
    );
  }

  /**
   * « Le faire sur tout le devis » : la demande sur un poste allait au-delà (offreToutLeDevis, un champ sûr du serveur) ; la
   * même demande repart sur tout le devis, par un nouvel appel à l'IA, seulement sur ce geste du patron. Après une question,
   * la question et la demande de départ suivent (`reprise`).
   */
  function toutLeDevis(apresRelecture = false, texteDeLaRelance?: string) {
    // Pendant la relance qui suit une version dépassée, l'offre n'est pas recontrôlée : le geste est déjà fait, et la page
    // relue peut montrer la proposition comme « le devis a changé » (offreToutLeDevis devient faux). Rien ne se perd sans le dire.
    if (etat.etat === "aucune") return apresRelecture ? setErreur("La demande n'a pas pu repartir : redonnez-la.") : undefined;
    if (!apresRelecture && !offreToutLeDevis(etat)) return;
    const consigne = texteDeLaRelance ?? etat.consigne;
    const reprise = etat.jobId;
    const depart = etat.depart ?? null;
    setErreur(null);
    d.apresEnregistrement(
      () =>
        demarrer(async () => {
          const version = d.version();
          lancement.current = true;
          const r: ResultatConsigne = await auReseau(() => donnerUneConsigne(d.quoteId, { version, consigne, portee: TOUT_LE_DEVIS, reprise }));
          lancement.current = false;
          if (r.error || !r.jobId) return apresLeRefus(r, "toutLeDevis", consigne, version, apresRelecture);
          setEtat({ etat: "en_cours", jobId: r.jobId, consigne, portee: TOUT_LE_DEVIS, posteVise: null, depart, intention: null, depuis: new Date().toISOString() });
          setNouvelle(false);
          fermeLe.current = null;
        }),
      pasEnregistre,
    );
  }

  // Une demande refusée pour une version dépassée : dès que la page a relu le devis (versionEcran plus récente, postes relus
  // posés), la même demande repart, une seule fois ; rien au bout de RELECTURE_DU_DEVIS_MS : la phrase le dit.
  const versionEcran = d.versionEcran;
  useEffect(() => {
    if (!relance) return;
    const suite = suiteDeLaRelecture({ versionRefusee: relance.versionRefusee, versionEcran, ecouleMs: Date.now() - relance.depuis });
    if (suite === "attendre") {
      const minuteur = setTimeout(() => setRelance((x) => (x ? { ...x } : x)), Math.max(0, relance.depuis + RELECTURE_DU_DEVIS_MS - Date.now()) + 50);
      return () => clearTimeout(minuteur);
    }
    // Une fois, juste avant la relance (ou le message) : la demande en attente est retirée.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRelance(null);
    if (suite === "abandonner") return setErreur(DEVIS_PAS_RELU);
    if (relance.geste === "refaire") refaire(true);
    else if (relance.geste === "toutLeDevis") toutLeDevis(true, relance.texte);
    else if (relance.geste === "repondre") repondreLe(relance.texte, true);
    else lancerAvec(relance.texte, porteeSaisie, null, () => setTexte(""), true);
    // Les gestes sont ceux de ce rendu (l'état relu) ; l'effet ne repart que pour une autre relance ou une autre version.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relance, versionEcran]);

  /**
   * « Changer la demande » : la saisie, la demande d'avant déjà écrite (après une question : la demande de départ, puis la
   * réponse), avec sa portée (même après un rechargement). Un poste qui a changé de place ou de texte : la demande repasse sur
   * tout le devis, et la phrase le dit. Une ancienne demande « ajout seulement » repart sur tout le devis (entreeDeLaReecriture).
   */
  function changerLaDemande() {
    if (etat.etat === "aucune") return;
    const p = etat.portee;
    setTexte(demandeAReecrire(etat));
    setNouvelle(true);
    setErreur(null);
    const reecrite = entreeDeLaReecriture(etat);
    if (reecrite) return setEntree({ sorte: reecrite });
    if (p.sorte !== "poste") return setEntree({ sorte: "devis" });
    const cle = d.cleAuRang(p.rang);
    if (cle && posteToujoursEnPlace(etat, d.designationAuRang)) return setEntree({ sorte: "poste", cle, rang: p.rang, designation: designationVisee(etat) ?? "" });
    setEntree({ sorte: "devis" });
    setErreur(`Le poste ${p.rang + 1} a changé de place ou de texte : cette demande vaut maintenant pour tout le devis. Relisez-la.`);
  }

  /** « Annuler » (une proposition, une question) ou « Arrêter l'IA » (pendant le travail) : rien n'est écrit dans le devis. */
  function annuler(arret = false) {
    if (etat.etat === "aucune") return;
    const demande = demandeDe(etat);
    demarrer(async () => {
      const r = await auReseau(() => annulerLaProposition(d.quoteId, { jobId: demande.jobId }));
      if (r.error) {
        // Appliquée entre-temps sur un autre appareil (ou changée) : la page relue montre l'état écrit, avec son retour en arrière.
        setErreur(r.error);
        d.relire();
        return;
      }
      setEtat({ etat: "annulee", ...demande });
      setOuvert(false);
      // Le serveur dit ce qui s'est passé : IA arrêtée avant de commencer, ou demande abandonnée (l'appel était peut-être parti).
      montrer(r.message ?? (arret ? "Demande abandonnée : sa réponse sera ignorée. Le devis n'a pas changé." : "Proposition annulée : le devis n'a pas changé."));
    });
  }

  /**
   * « Fermer » après « rien à changer » ou un échec : la réponse est marquée vue chez le serveur (fermerLaReponse), pour que ni
   * cet appareil ni un autre ne la remontre. Le panneau se ferme tout de suite ; un refus du serveur est dit en message.
   */
  function ecarter() {
    if (etat.etat !== "sans_effet" && etat.etat !== "echec") return fermer();
    const demande = demandeDe(etat);
    setEtat({ etat: "annulee", ...demande });
    setTexte("");
    setEntree({ sorte: "devis" });
    setOuvert(false);
    void auReseau(() => fermerLaReponse(d.quoteId, { jobId: demande.jobId }))
      .then((r) => {
        if (r.error) montrer(`${r.error} La réponse de l'IA pourra revenir au prochain chargement.`);
      })
      .catch(() => montrer("Pas de réseau : la réponse de l'IA pourra revenir au prochain chargement."));
  }

  const positions = positionsDeLaPage(d.postes);
  const relecture = etat.etat === "prete" ? etatDeLaRelecture(positions, etat.proposition, choix) : null;

  /** « Revenir au devis d'avant les changements de l'IA » (la ligne, ou « Annuler » du message) : rien d'autre ne change. */
  async function revenirSansDemander(demande: DemandeDonnee): Promise<{ error?: string } | void> {
    const r = await auReseau(() => revenirAvantLaConsigne(d.quoteId, { jobId: demande.jobId, confirmeCorrection: d.correction() }));
    if (r.error) return { error: r.error };
    setEtat({ etat: "defaite", ...demande });
    d.relire();
  }

  function revenir() {
    if (etat.etat !== "appliquee") return;
    const demande = demandeDe(etat);
    const id = demande.jobId;
    d.apresEnregistrement(() =>
      demarrer(async () => {
        const e = await d.executer(
          (confirme) => auReseau(() => revenirAvantLaConsigne(d.quoteId, { jobId: id, confirmeCorrection: confirme })),
          (r) => {
            setEtat({ etat: "defaite", ...demande });
            montrer(r.message ?? "Le devis est revenu comme avant les changements de l'IA.", { suivre: true });
            d.relire();
          },
        );
        if (e) montrer(e);
      }),
    );
  }

  function appliquer() {
    if (etat.etat !== "prete" || !relecture || !relecture.bouton.disponible) return;
    const { proposition } = etat;
    const demande = demandeDe(etat);
    const id = demande.jobId;
    const envoi = relecture.envoi;
    const gardees = envoi.gardes.map((i) => proposition.changements[i]);
    setErreur(null);
    d.apresEnregistrement(
      () =>
      demarrer(async () => {
        const e = await d.executer(
          (confirme) => auReseau(() => appliquerLaProposition(d.quoteId, { jobId: id, gardes: envoi.gardes, quantites: envoi.quantites, prix: envoi.prix, confirmeCorrection: confirme })),
          (r) => {
            const version = (r as ResultatConsigne).version ?? d.version();
            setEtat({ etat: "appliquee", ...demande, proposition, version, defaisable: true, appliqueeLe: new Date().toISOString(), nombre: gardees.length });
            setOuvert(false);
            montrer(messageApresApplication(gardees), { annuler: () => revenirSansDemander(demande) });
            d.relire();
          },
        );
        if (!e) return;
        // Appliquée entre-temps (un autre appareil, un second appui) : la page relue montre l'état écrit.
        if (e === CHANGEMENTS_DEJA_APPLIQUES) {
          montrer(e);
          d.relire();
          return;
        }
        // Le devis ou les prix ont changé depuis la proposition : elle ne vaut plus, « Refaire avec la même demande ». La page
        // se relit tout de suite : la liste derrière le panneau montre le devis tel qu'il est (changé dans un autre onglet).
        const devisModifie = /^Le devis a été modifié depuis la proposition/.test(e);
        if (/depuis la proposition/.test(e)) setEtat({ ...etat, devisChange: true });
        if (devisModifie) d.relire();
        // « Le devis a été modifié depuis la proposition » : le panneau le dit déjà (PROPOSITION_PERIMEE), pas deux fois.
        setErreur(devisModifie ? null : e);
      }),
      pasEnregistre,
    );
  }

  // La phrase en tête quand une entrée a ouvert une autre demande qui attend : relue sur l'état du moment (une proposition
  // qui ne vaut plus le dit, « Refaites-la »), et seulement tant que cette demande-là attend.
  const avis = ouvert && avisPar && avisPar.jobId === jobId ? avisDeLEntree(etat, avisPar.voulue) : null;

  return {
    etat,
    phase,
    portee,
    entree,
    ouvert,
    /** Un geste en route, ou une demande qui attend la relecture du devis pour repartir. */
    enCours: enCours || relance !== null,
    erreur,
    /** Ce que fait l'écran sans que le patron ait à agir (le devis se relit avant que la demande reparte). */
    statut: relance ? DEVIS_SE_RELIT : null,
    avis,
    texte,
    setTexte,
    reponse,
    setReponse,
    choix,
    setChoix,
    relecture,
    ouvrir,
    voir,
    fermer,
    lancer: () => lancer(),
    repondre,
    repondreAvec,
    refaire: () => refaire(),
    /** « Le faire sur tout le devis » s'offre (une demande sur un poste qui allait au-delà), et son geste. */
    offreToutLeDevis: offreToutLeDevis(etat),
    toutLeDevis: () => toutLeDevis(),
    changerLaDemande,
    annuler,
    ecarter,
    appliquer,
    revenir,
    /** La dictée de ce navigateur n'a pas répondu pendant cette visite : le champ passe avant « Parler » (src/kit/parler.tsx). */
    dicteeMuette,
    /** La portée de la demande est connue : toujours, dès qu'il y a une demande (le serveur la donne dans chaque état). */
    porteeConnue: porteeDeLEtat(etat) !== null,
    /** La demande vit dans la colonne de droite (ordinateur large, tout le devis), pas dans un panneau. */
    dansLaColonne: d.large && portee.sorte === "devis",
  };
}

