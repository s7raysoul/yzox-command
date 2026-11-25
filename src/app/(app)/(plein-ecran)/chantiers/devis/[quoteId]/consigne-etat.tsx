"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { annulerLaProposition, appliquerLaProposition, donnerUneConsigne, lireLaConsigne, revenirAvantLaConsigne, type ResultatConsigne } from "@/app/(app)/_devis/consigne-actions";
import { auReseau } from "@/lib/au-reseau";
import { useMessage } from "@/kit/message";
import { TOUT_LE_DEVIS, type Portee } from "@/quotes/consigne";
import type { EtatConsigne } from "@/quotes/consigne-serveur";
import {
  attendQuelqueChose,
  carteDuHaut,
  CHOIX_VIDE,
  delaiDeRelecture,
  etatDeLaRelecture,
  messageApresApplication,
  phaseDeLaConsigne,
  porteeDeLEtat,
  positionsDeLaPage,
  type Choix,
  type Ligne,
  type Phase,
} from "./consigne-ecran";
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

const ECARTEE = (quoteId: string) => `consigne-ecartee:${quoteId}`;

function lireEcartee(quoteId: string): string | null {
  try {
    return window.localStorage.getItem(ECARTEE(quoteId));
  } catch {
    return null;
  }
}

function noterEcartee(quoteId: string, jobId: string) {
  try {
    window.localStorage.setItem(ECARTEE(quoteId), jobId);
  } catch {
    // Stockage refusé (navigation privée) : la carte reviendra au prochain chargement, rien de grave.
  }
}

export type DependancesConsigne = {
  quoteId: string;
  /** L'état lu par la page (lireLaConsigneDuDevis : deux lectures de tables). */
  initiale: EtatConsigne;
  /** Les postes lus par la page : ceux de la proposition tant que le devis n'a pas changé (le total de la sélection). */
  postes: PosteServeur[];
  /** La version que l'écran a enregistrée (enr.version). */
  version: () => number;
  /** Tout enregistrer d'abord, puis le geste (la règle des autres actions de l'écran). */
  apresEnregistrement: (geste: () => void) => void;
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
  const [lancees, setLancees] = useState<Map<string, Portee>>(() => new Map());
  const [ecartee, setEcartee] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  // Relire l'état : la date où le panneau a été fermé pendant le travail, et un compteur pour relancer la relecture.
  const fermeLe = useRef<number | null>(null);
  const ouvertRef = useRef(false);
  const [relancer, setRelancer] = useState(0);
  const vuLe = useRef(new Map<string, number>());

  useEffect(() => {
    ouvertRef.current = ouvert;
  }, [ouvert]);
  useEffect(() => {
    // Lu après l'hydratation : le stockage du navigateur n'existe pas au rendu du serveur.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- une seule lecture, au montage
    setEcartee(lireEcartee(d.quoteId));
  }, [d.quoteId]);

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

  const porteeSaisie: Portee = entree.sorte === "poste" ? { sorte: "poste", rang: entree.rang } : entree.sorte === "ajout" ? { sorte: "ajout" } : TOUT_LE_DEVIS;
  // Un échec ou « rien à changer » écartés : la saisie reprend sa place (la colonne de l'ordinateur, le panneau).
  const phase: Phase = phaseDeLaConsigne(etat, nouvelle || (jobId !== null && ecartee === jobId));
  const portee: Portee = phase === "saisie" ? porteeSaisie : (porteeDeLEtat(etat, lancees) ?? TOUT_LE_DEVIS);

  function ouvrir(e: Entree) {
    const attend = attendQuelqueChose(etat);
    setNouvelle(!attend);
    if (!attend) {
      const memeEntree = e.sorte === entree.sorte && (e.sorte !== "poste" || (entree.sorte === "poste" && entree.cle === e.cle));
      if (!memeEntree) setTexte("");
      setEntree(e);
    }
    setErreur(null);
    fermeLe.current = null;
    setOuvert(true);
  }

  /** La carte du haut (ou le message) touchée : ce qui attend, et la relecture repart si l'IA travaille encore. */
  function voir() {
    setNouvelle(false);
    setErreur(null);
    fermeLe.current = null;
    setOuvert(true);
    setRelancer((n) => n + 1);
  }

  function fermer() {
    setOuvert(false);
    setErreur(null);
    if (etat.etat === "en_cours") fermeLe.current = Date.now();
    // Une demande sur un poste ou d'ajout, fermée sans être envoyée : la colonne de droite repart d'une demande sur tout le devis.
    if (phase === "saisie" && entree.sorte !== "devis") {
      setEntree({ sorte: "devis" });
      setTexte("");
    }
  }

  function lancerAvec(consigne: string, porteeVoulue: Portee | null, suiteDe: string | null, apres?: () => void) {
    const lu = consigne.trim();
    if (!lu) return setErreur(suiteDe ? "Écrivez ou dites votre réponse." : "Écrivez ou dites ce que l'IA doit changer.");
    setErreur(null);
    d.apresEnregistrement(() =>
      demarrer(async () => {
        // Le rang du poste relu après l'enregistrement (il a pu bouger) : un poste jamais enregistré ne se change pas avec l'IA.
        let p = porteeVoulue;
        if (p?.sorte === "poste" && entree.sorte === "poste" && !suiteDe) {
          const rang = d.rangDuPoste(entree.cle);
          if (rang === null) return setErreur("Ce poste n'est pas encore enregistré : complétez-le d'abord.");
          p = { sorte: "poste", rang };
        }
        lancement.current = true;
        const r: ResultatConsigne = await auReseau(() => donnerUneConsigne(d.quoteId, { version: d.version(), consigne: lu, portee: p, suiteDe }));
        lancement.current = false;
        if (r.error || !r.jobId) return setErreur(r.error ?? "La demande n'a pas pu partir : réessayez.");
        const id = r.jobId;
        const porteeLancee = suiteDe ? (lancees.get(suiteDe) ?? p ?? TOUT_LE_DEVIS) : (p ?? TOUT_LE_DEVIS);
        setLancees((m) => new Map(m).set(id, porteeLancee));
        setEtat({ etat: "en_cours", jobId: id, consigne: lu, depuis: new Date().toISOString() });
        setNouvelle(false);
        fermeLe.current = null;
        apres?.();
      }),
    );
  }

  const lancer = () => lancerAvec(texte, porteeSaisie, null, () => setTexte(""));
  const repondre = () => etat.etat === "question" && lancerAvec(reponse, null, etat.jobId, () => setReponse(""));

  /** « Refaire avec la même demande » : la même demande et la même portée ; un poste qui a bougé fait repasser par la saisie. */
  function refaire() {
    if (etat.etat !== "prete" && etat.etat !== "echec") return;
    const p = etat.etat === "prete" ? etat.proposition.portee : (lancees.get(etat.jobId) ?? null);
    if (!p) return changerLaDemande();
    if (p.sorte === "poste" && etat.etat === "prete") {
      const vise = etat.proposition.changements.find((c) => c.sorte === "modifie" && c.rang === p.rang && !(c as Ligne).lie);
      const avant = vise && vise.sorte === "modifie" ? vise.avant.designation : null;
      if (avant !== null && d.designationAuRang(p.rang) !== avant) {
        changerLaDemande();
        return setErreur("Le poste a changé de place ou de texte : relisez la demande, puis préparez-la de nouveau.");
      }
    }
    const consigne = etat.consigne;
    d.apresEnregistrement(() =>
      demarrer(async () => {
        lancement.current = true;
        const r: ResultatConsigne = await auReseau(() => donnerUneConsigne(d.quoteId, { version: d.version(), consigne, portee: p }));
        lancement.current = false;
        if (r.error || !r.jobId) return setErreur(r.error ?? "La demande n'a pas pu partir : réessayez.");
        const id = r.jobId;
        setLancees((m) => new Map(m).set(id, p));
        setEtat({ etat: "en_cours", jobId: id, consigne, depuis: new Date().toISOString() });
        setNouvelle(false);
      }),
    );
  }

  /** « Changer la demande » : la saisie, la demande d'avant déjà écrite. */
  function changerLaDemande() {
    if (etat.etat === "aucune") return;
    const p = porteeDeLEtat(etat, lancees);
    setTexte(etat.consigne);
    if (p?.sorte === "ajout") setEntree({ sorte: "ajout" });
    else if (p?.sorte !== "poste") setEntree({ sorte: "devis" });
    setNouvelle(true);
    setErreur(null);
  }

  /** « Annuler » (une proposition, une question) ou « Arrêter l'IA » (pendant le travail) : rien n'est écrit dans le devis. */
  function annuler(arret = false) {
    if (etat.etat === "aucune") return;
    const { jobId: id, consigne } = etat;
    demarrer(async () => {
      const r = await auReseau(() => annulerLaProposition(d.quoteId, { jobId: id }));
      if (r.error) return setErreur(r.error);
      setEtat({ etat: "annulee", jobId: id, consigne });
      setOuvert(false);
      montrer(arret ? "IA arrêtée : le devis n'a pas changé." : (r.message ?? "Proposition annulée : le devis n'a pas changé."));
    });
  }

  /** « Fermer » après « rien à changer » ou un échec : la carte du haut ne revient pas (ce navigateur s'en souvient). */
  function ecarter() {
    if (etat.etat !== "sans_effet" && etat.etat !== "echec") return fermer();
    noterEcartee(d.quoteId, etat.jobId);
    setEcartee(etat.jobId);
    setTexte("");
    setEntree({ sorte: "devis" });
    // « Rien à changer » se range aussi chez le serveur (annulée) ; un échec n'y laisse rien à ranger.
    if (etat.etat === "sans_effet") void auReseau(() => annulerLaProposition(d.quoteId, { jobId: etat.jobId }));
    setOuvert(false);
  }

  const positions = positionsDeLaPage(d.postes);
  const relecture = etat.etat === "prete" ? etatDeLaRelecture(positions, etat.proposition, choix) : null;

  /** « Revenir au devis d'avant les changements de l'IA » (la ligne, ou « Annuler » du message) : rien d'autre ne change. */
  async function revenirSansDemander(id: string, consigne: string): Promise<{ error?: string } | void> {
    const r = await auReseau(() => revenirAvantLaConsigne(d.quoteId, { jobId: id, confirmeCorrection: d.correction() }));
    if (r.error) return { error: r.error };
    setEtat({ etat: "defaite", jobId: id, consigne });
    d.relire();
  }

  function revenir() {
    if (etat.etat !== "appliquee") return;
    const { jobId: id, consigne } = etat;
    d.apresEnregistrement(() =>
      demarrer(async () => {
        const e = await d.executer(
          (confirme) => auReseau(() => revenirAvantLaConsigne(d.quoteId, { jobId: id, confirmeCorrection: confirme })),
          (r) => {
            setEtat({ etat: "defaite", jobId: id, consigne });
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
    const { jobId: id, consigne, proposition } = etat;
    const envoi = relecture.envoi;
    const gardees = envoi.gardes.map((i) => proposition.changements[i]);
    setErreur(null);
    d.apresEnregistrement(() =>
      demarrer(async () => {
        const e = await d.executer(
          (confirme) => auReseau(() => appliquerLaProposition(d.quoteId, { jobId: id, gardes: envoi.gardes, quantites: envoi.quantites, prix: envoi.prix, confirmeCorrection: confirme })),
          (r) => {
            const version = (r as ResultatConsigne).version ?? d.version();
            setEtat({ etat: "appliquee", jobId: id, consigne, proposition, version, defaisable: true });
            setOuvert(false);
            montrer(messageApresApplication(gardees), { annuler: () => revenirSansDemander(id, consigne) });
            d.relire();
          },
        );
        if (!e) return;
        // Le devis ou les prix ont changé depuis la proposition : elle ne vaut plus, « Refaire avec la même demande ».
        if (/depuis la proposition/.test(e)) setEtat({ ...etat, devisChange: true });
        setErreur(e);
      }),
    );
  }

  return {
    etat,
    phase,
    portee,
    entree,
    ouvert,
    enCours,
    erreur,
    texte,
    setTexte,
    reponse,
    setReponse,
    choix,
    setChoix,
    relecture,
    ecartee,
    ouvrir,
    voir,
    fermer,
    lancer,
    repondre,
    refaire,
    changerLaDemande,
    annuler,
    ecarter,
    appliquer,
    revenir,
    /** La portée de la demande en cours est connue (lancée sur cet écran, ou lue dans la proposition). */
    porteeConnue: porteeDeLEtat(etat, lancees) !== null,
    /** La demande vit dans la colonne de droite (ordinateur large, tout le devis), pas dans un panneau. */
    dansLaColonne: d.large && portee.sorte === "devis",
  };
}

