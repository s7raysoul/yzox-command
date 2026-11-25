"use client";

import { Check, CircleAlert, Library, LoaderCircle, Plus, Sparkles, Undo2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { annulerLaProposition, appliquerLaProposition, donnerUneConsigne, lireLaConsigne, revenirAvantLaConsigne, type ResultatConsigne } from "@/app/(app)/_devis/consigne-actions";
import { formatAmount } from "@/estimates/numbers";
import { auReseau } from "@/lib/au-reseau";
import { Bouton } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { ZoneTexte } from "@/kit/champ";
import { cn } from "@/kit/cn";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { Pastille } from "@/kit/pastille";
import { ajouterLaPhrase, BoutonParler } from "@/kit/parler";
import { TOUT_LE_DEVIS, type Portee, type PosteResume, type Proposition } from "@/quotes/consigne";
import type { EtatConsigne } from "@/quotes/consigne-serveur";
import { quoteLineTotal } from "@/quotes/positions";
import {
  attendQuelqueChose,
  avecCases,
  avecLExemple,
  carteDuHaut,
  ceQueLeTotalNeComptePas,
  CHOIX_VIDE,
  delaiDeRelecture,
  differenceDeMots,
  etatDeLaRelecture,
  exemplesDeLaSaisie,
  groupesDeLaRelecture,
  introDeLaSaisie,
  libelleDeLaDemande,
  messageApresApplication,
  pastillesDeLaRelecture,
  phaseDeLaConsigne,
  porteeDeLEtat,
  positionsDeLaPage,
  prixADonner,
  prixTape,
  quantiteADonner,
  quantitesEncoreADonner,
  RAPPEL_SAISIE,
  resumeDesChangements,
  texteDuBoutonPreparer,
  titreDeLaRelecture,
  titreDeLaSaisie,
  type Choix,
  type Ligne,
  type Phase,
} from "./consigne-ecran";
import { parUnite } from "./panneau-poste";
import type { Executer } from "./pour-ce-devis";
import type { PosteServeur } from "./types";

// « Modifier avec l'IA » (maquette acceptée le 25.11.2026) : trois entrées (tout le devis, un poste, des postes à ajouter), un
// seul panneau, une seule relecture. Au téléphone, tout passe par un panneau qui monte du bas ; sur ordinateur large, la demande
// vit dans la colonne de droite et les changements d'une demande sur tout le devis prennent la place de la liste des postes.
// Rien n'est écrit dans le devis avant « Appliquer » (src/quotes/consigne-serveur.ts) ; la logique de l'écran est dans
// consigne-ecran.ts (testée).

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

const ECARTEE = (quoteId: string) => `yzox-consigne-ecartee:${quoteId}`;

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
  const setChoix = (f: (c: Choix) => Choix) => jobId && setChoixPar({ jobId, choix: f(choix) });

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
  const phase: Phase = phaseDeLaConsigne(etat, nouvelle);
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

export type Consigne = ReturnType<typeof useConsigne>;

// ——— Ce qui attend, en haut du devis ———

/** Au téléphone, panneau fermé : ce qui attend le patron (l'IA travaille, ses changements sont prêts, une question…). */
export function CarteEtatConsigne({ c }: { c: Consigne }) {
  const carte = carteDuHaut(c.etat, c.ecartee);
  if (!carte) return null;
  const doux = carte.sorte === "prete" || carte.sorte === "question";
  return (
    <section
      aria-live="polite"
      className={cn("flex flex-col gap-3 rounded-carte px-[18px] py-4", doux ? "bg-action-douce" : carte.sorte === "perimee" || carte.sorte === "echec" ? "bg-presse-fond" : "bg-carte shadow-carte")}
    >
      <p className={cn("flex items-start gap-2.5 text-courant font-bold", doux ? "text-action-texte" : carte.sorte === "travail" || carte.sorte === "sans_effet" ? "text-encre" : "text-presse")}>
        {carte.sorte === "travail" ? (
          <LoaderCircle aria-hidden className="mt-0.5 size-5 shrink-0 animate-spin stroke-2 motion-reduce:animate-none" />
        ) : carte.sorte === "perimee" || carte.sorte === "echec" ? (
          <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        ) : (
          <Sparkles aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        )}
        <span>{carte.texte}</span>
      </p>
      <Bouton large variante={doux ? "principal" : "secondaire"} onClick={c.voir}>
        {carte.bouton}
      </Bouton>
    </section>
  );
}

/** Après « Appliquer », tant que rien n'a changé depuis dans le devis : revenir au devis d'avant. */
export function LigneRevenir({ c, versionEcran }: { c: Consigne; versionEcran: number }) {
  const e = c.etat;
  if (e.etat !== "appliquee" || !e.defaisable || e.version !== versionEcran) return null;
  return (
    <button
      type="button"
      onClick={c.revenir}
      disabled={c.enCours}
      className="flex min-h-16 w-full items-center gap-3.5 rounded-carte bg-carte px-[18px] py-3 text-left shadow-carte hover:bg-carte-2/60 disabled:opacity-60"
    >
      {c.enCours ? <LoaderCircle aria-hidden className="size-[22px] shrink-0 animate-spin stroke-2 text-encre-2 motion-reduce:animate-none" /> : <Undo2 aria-hidden className="size-[22px] shrink-0 stroke-2 text-encre-2" />}
      <span className="min-w-0 flex-1">
        <span className="block text-courant font-semibold">Revenir au devis d&apos;avant les changements de l&apos;IA</span>
        <span className="mt-0.5 line-clamp-2 text-second text-encre-2">Votre demande : « {e.consigne} »</span>
      </span>
    </button>
  );
}

// ——— Les morceaux du panneau ———

function BlocDemande({ libelle, texte }: { libelle: string; texte: string }) {
  return (
    <div className="rounded-tuile bg-carte-2 px-4 py-3">
      <p className="text-second font-semibold text-encre-2">{libelle}</p>
      <p className="mt-0.5 line-clamp-6 text-courant [overflow-wrap:anywhere]">« {texte} »</p>
    </div>
  );
}

function Erreur({ texte }: { texte: string | null }) {
  if (!texte) return null;
  return (
    <p role="alert" className="flex items-start gap-1.5 text-second font-semibold text-erreur">
      <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
      {texte}
    </p>
  );
}

function Saisie({ c, compacte = false }: { c: Consigne; compacte?: boolean }) {
  const portee = c.phase === "saisie" ? c.portee : TOUT_LE_DEVIS;
  return (
    <div className="flex flex-col gap-3.5">
      <BoutonParler coupee={c.enCours || (!c.ouvert && !compacte)} onTexte={(t) => c.setTexte((x) => ajouterLaPhrase(x, t))} />
      <ZoneTexte
        id={compacte ? "consigne-colonne" : "consigne-panneau"}
        label="Ou écrivez"
        value={c.texte}
        maxLength={2000}
        rows={compacte ? 3 : 4}
        onChange={(e) => c.setTexte(e.target.value)}
        placeholder="Ce qu'il faut changer"
        className={compacte ? "[&_textarea]:min-h-24" : undefined}
      />
      <div>
        <p className="mx-1 mb-1.5 text-second font-semibold text-encre-2">Par exemple</p>
        {/* Une rangée qui défile au doigt : chaque exemple pose son début de phrase, le patron finit. */}
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
          {exemplesDeLaSaisie(portee).map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => {
                c.setTexte((x) => avecLExemple(x, ex));
                document.getElementById(compacte ? "consigne-colonne" : "consigne-panneau")?.focus();
              }}
              className="min-h-12 shrink-0 rounded-full px-4 text-courant font-semibold whitespace-nowrap shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2"
            >
              {ex.trim()}
            </button>
          ))}
        </div>
      </div>
      <p className="flex items-start gap-2 text-second text-encre-2">
        <Check aria-hidden className="mt-px size-4 shrink-0 stroke-2 text-action-texte" />
        {RAPPEL_SAISIE}
      </p>
      <Erreur texte={c.erreur} />
    </div>
  );
}

function Travail({ c }: { c: Consigne }) {
  return (
    <div className="flex flex-col gap-3.5">
      {c.etat.etat !== "aucune" && <BlocDemande libelle={libelleDeLaDemande(c.portee)} texte={c.etat.consigne} />}
      <p role="status" className="flex items-center gap-2.5 text-courant font-semibold">
        <LoaderCircle aria-hidden className="size-5 shrink-0 animate-spin stroke-2 text-action-texte motion-reduce:animate-none" />
        L&apos;IA relit vos postes et cherche vos prix…
      </p>
      <p className="flex items-start gap-2.5 rounded-tuile bg-carte-2 px-4 py-3 text-courant">
        <Check aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-action-texte" />
        Rien ne change tant que vous n&apos;avez pas dit oui. Vous pouvez fermer : la réponse vous attendra en haut du devis.
      </p>
      <Erreur texte={c.erreur} />
    </div>
  );
}

function Question({ c }: { c: Consigne }) {
  if (c.etat.etat !== "question") return null;
  return (
    <div className="flex flex-col gap-3.5">
      <BlocDemande libelle={libelleDeLaDemande(c.portee)} texte={c.etat.consigne} />
      <div>
        <p className="mx-1 text-second font-semibold text-encre-2">L&apos;IA vous demande</p>
        <p className="mx-1 mt-0.5 text-titre-carte font-bold">{c.etat.question}</p>
      </div>
      <BoutonParler coupee={c.enCours || !c.ouvert} onTexte={(t) => c.setReponse((x) => ajouterLaPhrase(x, t))} />
      <ZoneTexte id="consigne-reponse" label="Ou écrivez votre réponse" value={c.reponse} maxLength={2000} rows={3} onChange={(e) => c.setReponse(e.target.value)} placeholder="Votre réponse" />
      <Erreur texte={c.erreur} />
    </div>
  );
}

function Perimee({ c }: { c: Consigne }) {
  if (c.etat.etat === "aucune") return null;
  return (
    <div className="flex flex-col gap-3.5">
      <BlocDemande libelle={libelleDeLaDemande(c.portee)} texte={c.etat.consigne} />
      <p className="flex items-start gap-2.5 rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse">
        <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        <span>{c.erreur ?? "Le devis a changé pendant que l'IA travaillait : ses changements ne valent plus. Rien n'a été modifié."}</span>
      </p>
    </div>
  );
}

function SansEffet({ c }: { c: Consigne }) {
  if (c.etat.etat !== "sans_effet") return null;
  return (
    <div className="flex flex-col gap-3.5">
      <BlocDemande libelle={libelleDeLaDemande(c.portee)} texte={c.etat.consigne} />
      <div className="rounded-tuile bg-carte-2 px-4 py-3 text-courant">
        <p className="font-bold">L&apos;IA n&apos;a rien trouvé à changer.</p>
        {c.etat.resume && <p className="mt-1 text-encre-2">{c.etat.resume}</p>}
        {c.etat.nonFait.length > 0 && (
          <ul className="mt-1.5 flex list-disc flex-col gap-1 pl-5 text-second text-encre-2">
            {c.etat.nonFait.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        )}
      </div>
      <Erreur texte={c.erreur} />
    </div>
  );
}

function Echec({ c }: { c: Consigne }) {
  if (c.etat.etat !== "echec") return null;
  return (
    <div className="flex flex-col gap-3.5">
      <BlocDemande libelle={libelleDeLaDemande(c.portee)} texte={c.etat.consigne} />
      <p className="flex items-start gap-2.5 rounded-tuile bg-presse-fond px-4 py-3 text-courant text-presse">
        <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        <span>
          <b>L&apos;IA n&apos;a pas pu préparer vos changements.</b> {c.etat.erreur} Rien n&apos;a été modifié.
        </span>
      </p>
      <Erreur texte={c.erreur} />
    </div>
  );
}

// ——— La relecture ———

const uniteLue = (u: string | null) => (u ?? "").replace(/^m2$/i, "m²").replace(/^m3$/i, "m³");
const nombre = (n: number) => String(Number(n.toFixed(3)));

function Designation({ avant, apres }: { avant: string; apres: string }) {
  return (
    <p className="text-courant leading-snug font-semibold [overflow-wrap:anywhere]">
      {differenceDeMots(avant, apres).map((m, i) => (
        <span key={i}>
          {i > 0 && " "}
          {m.sorte === "retire" ? (
            <del className="font-medium text-encre-2 decoration-[1.5px]">
              <span className="sr-only">avant : </span>
              {m.texte}
            </del>
          ) : m.sorte === "ajoute" ? (
            <ins className="font-extrabold no-underline">
              <span className="sr-only">après : </span>
              {m.texte}
            </ins>
          ) : (
            m.texte
          )}
        </span>
      ))}
    </p>
  );
}

/** « 24 m × ~~96.00~~ 68.50 = 1'644.00 », ou « prix à donner » en orangé. */
function Calcul({ avant, apres: proposee, prixADonner: aDonner, prixTape: tape = null }: { avant: PosteResume | null; apres: PosteResume; prixADonner: boolean; prixTape?: number | null }) {
  // Un prix tapé dans la relecture : le calcul le montre, comme le total qui suit.
  const apres = tape !== null && proposee.prix === null ? { ...proposee, prix: tape, total: proposee.quantite !== null ? quoteLineTotal(proposee.quantite, tape) : null } : proposee;
  const qChange = avant && avant.quantite !== apres.quantite;
  const pChange = avant && avant.prix !== apres.prix;
  return (
    <p className="text-courant text-encre-2">
      {qChange && avant.quantite !== null && <del className="mr-1">{nombre(avant.quantite)}</del>}
      <span className={cn(qChange && "font-bold text-encre")}>{apres.quantite !== null ? nombre(apres.quantite) : ""}</span> {uniteLue(apres.unite)} ×{" "}
      {pChange && avant.prix !== null && <del className="mr-1">{formatAmount(avant.prix)}</del>}
      {apres.prix !== null ? (
        <>
          <span className={cn(pChange && "font-bold text-encre")}>{formatAmount(apres.prix)}</span> = <b className="text-encre">{apres.total !== null ? formatAmount(apres.total) : "—"}</b>
        </>
      ) : (
        <b className={cn(aDonner ? "text-presse" : "text-encre")}>prix à donner</b>
      )}
    </p>
  );
}

const CHAMP_RELECTURE =
  "w-full min-h-12 rounded-champ border-2 bg-carte px-3.5 text-[17px] text-encre placeholder:text-encre-3 focus:border-encre focus-visible:outline-none";

function CarteChangement({
  index,
  ligne,
  garde,
  case: avecCase,
  choix,
  erreurs,
  onBasculer,
  onQuantite,
  onPrix,
}: {
  index: number;
  ligne: Ligne;
  garde: boolean;
  case: boolean;
  choix: Choix;
  erreurs: Record<string, string>;
  onBasculer: () => void;
  onQuantite: (t: string) => void;
  onPrix: (t: string) => void;
}) {
  const cle = String(index);
  const apres = ligne.sorte === "ajoute" ? ligne.poste : ligne.sorte === "modifie" ? ligne.apres : null;
  const unite = apres?.unite ?? null;
  const aDonnerPrix = prixADonner(ligne);
  const aDonnerQuantite = quantiteADonner(ligne);
  const qId = `consigne-quantite-${index}`;
  const pId = `consigne-prix-${index}`;
  const tape = prixTape(choix.prix[cle]);
  const prixValable = garde && typeof tape === "number" ? tape : null;
  const verbe = ligne.sorte === "ajoute" ? "Garder cet ajout" : ligne.sorte === "retire" ? "Garder ce retrait" : "Garder ce changement";
  return (
    <article className={cn("overflow-hidden rounded-tuile border-2", garde ? "border-filet bg-carte" : "border-dashed border-filet-fort bg-fond")}>
      <div className="grid grid-cols-[32px_minmax(0,1fr)] gap-x-3 px-3.5 pt-3.5 pb-3">
        <span aria-hidden className={cn("grid size-8 place-items-center rounded-full text-[15px] font-bold", ligne.sorte === "ajoute" ? "bg-action-douce text-action-texte" : "bg-carte-2")}>
          {ligne.sorte === "ajoute" ? <Plus className="size-4 stroke-[2.6]" /> : ligne.rang + 1}
        </span>
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap gap-1.5">
            {!garde ? (
              <Pastille>{ligne.sorte === "ajoute" ? "Pas ajouté" : ligne.sorte === "retire" ? "Reste dans le devis" : "Reste comme avant"}</Pastille>
            ) : ligne.sorte === "ajoute" ? (
              <Pastille ton="action">Ajouté</Pastille>
            ) : ligne.sorte === "retire" ? (
              <Pastille>Retiré</Pastille>
            ) : (
              <Pastille>{ligne.lie ? "Lié" : "Changé"}</Pastille>
            )}
            {garde && aDonnerQuantite && <Pastille ton="presse">Quantité à donner</Pastille>}
            {garde && aDonnerPrix && <Pastille ton="presse">Prix à donner</Pastille>}
          </div>
          <span className="sr-only">{ligne.sorte === "ajoute" ? "Poste ajouté" : `Poste ${ligne.rang + 1}`}</span>
          {ligne.sorte === "modifie" && <Designation avant={ligne.avant.designation} apres={ligne.apres.designation} />}
          {ligne.sorte === "ajoute" && <p className="text-courant leading-snug font-bold [overflow-wrap:anywhere]">{ligne.poste.designation}</p>}
          {ligne.sorte === "retire" && (
            <p className="text-courant leading-snug font-semibold text-encre-2 [overflow-wrap:anywhere]">
              <del>{ligne.avant.designation}</del>
            </p>
          )}
          {ligne.sorte === "ajoute" && <p className="text-second text-encre-2">{ligne.apres === 0 ? "Se place au début du devis" : `Se place après le poste ${ligne.apres}`}</p>}

          {ligne.sorte === "modifie" && <Calcul avant={ligne.avant} apres={ligne.apres} prixADonner={aDonnerPrix && garde} prixTape={prixValable} />}
          {ligne.sorte === "modifie" && ligne.apres.option !== ligne.avant.option && (
            <p className="text-second font-semibold text-encre">{ligne.apres.option ? "Devient une option : pas comptée dans le total." : "Revient dans le devis de base."}</p>
          )}
          {ligne.sorte === "retire" && (
            <p className="text-courant text-encre-2">
              <del>
                {nombre(ligne.avant.quantite ?? 0)} {uniteLue(ligne.avant.unite)} {ligne.avant.total !== null ? `= ${formatAmount(ligne.avant.total)}` : ""}
              </del>{" "}
              · sort du devis
            </p>
          )}
          {ligne.sorte === "ajoute" && !aDonnerQuantite && <Calcul avant={null} apres={ligne.poste} prixADonner={aDonnerPrix && garde} prixTape={prixValable} />}

          {/* Quantité inconnue d'un poste ajouté : elle se donne ici, avant « Appliquer » (le serveur n'écrit jamais un poste sans
              quantité). Décoché, le poste ne bloque plus rien. */}
          {ligne.sorte === "ajoute" && aDonnerQuantite && garde && (
            <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
              <div>
                <label htmlFor={qId} className="mx-1 mb-1 block text-second font-semibold text-presse">
                  Quantité{unite ? ` en ${uniteLue(unite)}` : ""}
                </label>
                <input
                  id={qId}
                  inputMode="decimal"
                  value={choix.quantites[cle] ?? ""}
                  onChange={(e) => onQuantite(e.target.value)}
                  placeholder="à donner"
                  aria-invalid={erreurs[cle] ? true : undefined}
                  aria-describedby={erreurs[cle] ? `${qId}-erreur` : undefined}
                  className={cn(CHAMP_RELECTURE, erreurs[cle] ? "border-erreur" : (choix.quantites[cle] ?? "").trim() ? "border-filet-fort" : "border-presse-point")}
                />
              </div>
              <p className="pb-3 text-courant text-encre-2">× {ligne.poste.prix !== null ? formatAmount(ligne.poste.prix) : <b className="text-presse">prix à donner</b>}</p>
              {erreurs[cle] && (
                <p id={`${qId}-erreur`} className="col-span-2 mx-1 text-second font-semibold text-erreur">
                  {erreurs[cle]}
                </p>
              )}
            </div>
          )}

          {apres?.article && ligne.sorte !== "retire" && ligne.prix === "bibliotheque" && (
            <p className="flex items-start gap-1.5 text-second text-encre-2">
              <Library aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
              <span className="line-clamp-2" title={apres.article.designation}>
                Votre bibliothèque : {apres.article.designation}
              </span>
            </p>
          )}
          {aDonnerPrix && garde && (
            <div className="mt-1 flex flex-col gap-1.5">
              <p className="flex items-start gap-1.5 text-second font-semibold text-presse">
                <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
                <span>Pas de prix de votre bibliothèque pour ce poste : tapez-le ici, ou donnez-le plus tard dans le devis.</span>
              </p>
              <label htmlFor={pId} className="mx-1 block text-second font-semibold text-encre-2">
                Prix CHF{unite ? ` ${parUnite(unite)}` : ""} (facultatif)
              </label>
              <input
                id={pId}
                inputMode="decimal"
                value={choix.prix[cle] ?? ""}
                onChange={(e) => onPrix(e.target.value)}
                placeholder="Plus tard"
                aria-invalid={erreurs[`prix-${cle}`] ? true : undefined}
                aria-describedby={erreurs[`prix-${cle}`] ? `${pId}-erreur` : undefined}
                className={cn(CHAMP_RELECTURE, "max-w-48", erreurs[`prix-${cle}`] ? "border-erreur" : "border-filet-fort")}
              />
              {erreurs[`prix-${cle}`] && (
                <p id={`${pId}-erreur`} className="mx-1 text-second font-semibold text-erreur">
                  {erreurs[`prix-${cle}`]}
                </p>
              )}
            </div>
          )}
          {ligne.sorte !== "retire" && ligne.quantite === "postes" && <p className="text-second text-encre-2">Quantité reprise des postes du devis.</p>}
          {ligne.sorte !== "retire" && ligne.quantite === "consigne" && <p className="text-second text-encre-2">Quantité de votre demande.</p>}
          {ligne.raison && (
            <p className="flex items-start gap-1.5 text-second text-encre-2">
              <Sparkles aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
              <span>{ligne.raison}</span>
            </p>
          )}
        </div>
      </div>
      {avecCase && (
        <button
          type="button"
          role="checkbox"
          aria-checked={garde}
          onClick={onBasculer}
          className="flex min-h-14 w-full items-center gap-3.5 border-t border-filet px-3.5 py-2 text-left text-courant font-semibold hover:bg-carte-2/60"
        >
          <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-full transition-colors motion-reduce:transition-none", garde ? "bg-action text-sur-action" : "bg-carte shadow-[inset_0_0_0_2px_var(--filet-fort)]")}>
            {garde && <Check className="size-5 stroke-[2.6]" />}
          </span>
          {verbe}
        </button>
      )}
    </article>
  );
}

/** Les changements, chacun dans sa carte : le poste visé d'abord, puis les postes liés sous leur titre. */
export function ListeDesChangements({ c, proposition }: { c: Consigne; proposition: Proposition }) {
  const lignes = proposition.changements as Ligne[];
  const { principaux, lies } = groupesDeLaRelecture(lignes);
  const cases = avecCases(lignes);
  const ecartes = new Set(c.choix.ecartes);
  const erreurs = c.relecture?.erreurs ?? {};
  const carte = ({ index, ligne }: { index: number; ligne: Ligne }) => (
    <CarteChangement
      key={index}
      index={index}
      ligne={ligne}
      garde={!ecartes.has(index)}
      case={cases}
      choix={c.choix}
      erreurs={erreurs}
      onBasculer={() => c.setChoix((x) => ({ ...x, ecartes: x.ecartes.includes(index) ? x.ecartes.filter((i) => i !== index) : [...x.ecartes, index] }))}
      onQuantite={(t) => c.setChoix((x) => ({ ...x, quantites: { ...x.quantites, [String(index)]: t } }))}
      onPrix={(t) => c.setChoix((x) => ({ ...x, prix: { ...x.prix, [String(index)]: t } }))}
    />
  );
  return (
    <div className="flex flex-col gap-3">
      {principaux.map(carte)}
      {lies.length > 0 && (
        <>
          <h3 className="mx-1 mt-2 text-titre-carte font-bold">Postes liés</h3>
          <p className="-mt-2 mx-1 text-second text-encre-2">L&apos;IA les propose avec ce poste : gardez ceux que vous voulez.</p>
          {lies.map(carte)}
        </>
      )}
    </div>
  );
}

/** Le haut de la relecture : la demande, ce qui change en une phrase, les prix et quantités à donner, ce que l'IA n'a pas fait. */
function EnTeteRelecture({ c, proposition }: { c: Consigne; proposition: Proposition }) {
  const pastilles = pastillesDeLaRelecture(proposition.changements);
  return (
    <div className="flex flex-col gap-3">
      <BlocDemande libelle={libelleDeLaDemande(proposition.portee)} texte={proposition.consigne} />
      <div>
        <p className="mx-1 text-titre-carte font-bold">{resumeDesChangements(proposition.changements)}</p>
        {pastilles.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {pastilles.map((t) => (
              <Pastille key={t} ton="presse">
                {t}
              </Pastille>
            ))}
          </div>
        )}
        {avecCases(proposition.changements) && <p className="mx-1 mt-2 text-second text-encre-2">Décochez ce que vous ne voulez pas. Le total suit.</p>}
      </div>
      {proposition.nonFait.length > 0 && (
        <div className="rounded-tuile bg-carte-2 px-4 py-3">
          <p className="text-second font-bold">Ce que l&apos;IA n&apos;a pas fait</p>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-second text-encre-2">
            {proposition.nonFait.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}
      <span className="sr-only">{c.enCours ? "Un instant…" : ""}</span>
    </div>
  );
}

/** Le pied de la relecture : le nouveau total qui suit les cases, « Appliquer » (ou sa raison), « Annuler ». */
function PiedRelecture({ c, proposition }: { c: Consigne; proposition: Proposition }) {
  const r = c.relecture;
  if (!r) return null;
  // Une quantité qui manque bloque déjà « Appliquer » (sa raison est dite juste dessous) : le total ne le répète pas.
  const sans = ceQueLeTotalNeComptePas(r.totaux, r.bouton.disponible ? quantitesEncoreADonner(proposition.changements, c.choix) : 0);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <p className="text-titre-carte font-bold">Nouveau total</p>
          <p className="text-second text-encre-2">TVA comprise</p>
          {sans && <p className="text-second font-semibold text-presse">{sans}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p aria-live="polite" className="text-[22px] leading-tight font-extrabold whitespace-nowrap">
            CHF {formatAmount(r.totaux.gross)}
          </p>
          <p className="text-second whitespace-nowrap text-encre-2">avant : {formatAmount(r.avant.gross)}</p>
        </div>
      </div>
      {!r.bouton.disponible && r.bouton.raison && <p className="px-1 text-second font-semibold text-presse">{r.bouton.raison}</p>}
      <Erreur texte={c.erreur} />
      <Bouton large enCours={c.enCours} disabled={!r.bouton.disponible} onClick={c.appliquer}>
        {r.bouton.texte}
      </Bouton>
      <Bouton large variante="discret" taille="compacte" disabled={c.enCours} onClick={() => c.annuler()}>
        Annuler
      </Bouton>
    </div>
  );
}

/** Les boutons du bas de chaque état (panneau au téléphone, carte de la colonne sur ordinateur). */
function Pied({ c, dansLaColonne }: { c: Consigne; dansLaColonne: boolean }) {
  const e = c.etat;
  switch (c.phase) {
    case "saisie":
      return (
        <div className="flex flex-col gap-2">
          <Bouton large enCours={c.enCours} disabled={!c.texte.trim()} onClick={c.lancer}>
            {texteDuBoutonPreparer(c.portee)}
          </Bouton>
        </div>
      );
    case "travail":
      return (
        <div className="flex flex-col gap-2">
          {!dansLaColonne && (
            <Bouton large variante="secondaire" onClick={c.fermer}>
              Fermer, l&apos;IA continue
            </Bouton>
          )}
          <Bouton large variante="discret" taille="compacte" enCours={c.enCours} onClick={() => c.annuler(true)}>
            Arrêter l&apos;IA
          </Bouton>
        </div>
      );
    case "question":
      return (
        <div className="flex flex-col gap-2">
          <Bouton large enCours={c.enCours} disabled={!c.reponse.trim()} onClick={c.repondre}>
            Envoyer ma réponse
          </Bouton>
          <Bouton large variante="discret" taille="compacte" disabled={c.enCours} onClick={() => c.annuler()}>
            Annuler
          </Bouton>
        </div>
      );
    case "relecture":
      return e.etat === "prete" ? <PiedRelecture c={c} proposition={e.proposition} /> : null;
    case "perimee":
      return (
        <div className="flex flex-col gap-2">
          <Bouton large enCours={c.enCours} onClick={c.refaire}>
            Refaire avec la même demande
          </Bouton>
          <Bouton large variante="discret" taille="compacte" disabled={c.enCours} onClick={() => c.annuler()}>
            Annuler
          </Bouton>
        </div>
      );
    case "sans_effet":
      return (
        <div className="flex flex-col gap-2">
          <Bouton large onClick={c.changerLaDemande}>
            Changer la demande
          </Bouton>
          <Bouton large variante="discret" taille="compacte" onClick={c.ecarter}>
            Fermer
          </Bouton>
        </div>
      );
    case "echec":
      return (
        <div className="flex flex-col gap-2">
          {c.porteeConnue && e.etat === "echec" && (
            <Bouton large enCours={c.enCours} onClick={c.refaire}>
              Réessayer
            </Bouton>
          )}
          <Bouton large variante="secondaire" onClick={c.changerLaDemande}>
            Changer la demande
          </Bouton>
          <Bouton large variante="discret" taille="compacte" onClick={c.ecarter}>
            Fermer
          </Bouton>
        </div>
      );
    default:
      return null;
  }
}

function Corps({ c, compacte = false }: { c: Consigne; compacte?: boolean }) {
  const e = c.etat;
  switch (c.phase) {
    case "saisie":
      return <Saisie c={c} compacte={compacte} />;
    case "travail":
      return <Travail c={c} />;
    case "question":
      return <Question c={c} />;
    case "relecture":
      return e.etat === "prete" ? (
        <div className="flex flex-col gap-4">
          <EnTeteRelecture c={c} proposition={e.proposition} />
          <ListeDesChangements c={c} proposition={e.proposition} />
        </div>
      ) : null;
    case "perimee":
      return <Perimee c={c} />;
    case "sans_effet":
      return <SansEffet c={c} />;
    case "echec":
      return <Echec c={c} />;
    default:
      return null;
  }
}

/** Le titre du panneau, selon ce qu'il montre. */
export function titreDuPanneau(c: Pick<Consigne, "phase" | "portee" | "etat">): string {
  if (c.phase === "relecture" && c.etat.etat === "prete") return titreDeLaRelecture(c.etat.proposition);
  return titreDeLaSaisie(c.portee);
}

/**
 * Le panneau (téléphone, ordinateur moyen ; sur ordinateur large, seulement pour un poste ou des ajouts). `onRevenirAuPoste` :
 * ouvert depuis le panneau d'un poste, « Revenir au poste » y ramène tant que rien n'est parti.
 */
export function PanneauConsigne({ c, ouvert, onRevenirAuPoste }: { c: Consigne; ouvert: boolean; onRevenirAuPoste?: (() => void) | null }) {
  const intro = c.phase === "saisie" ? (c.entree.sorte === "poste" ? c.entree.designation : introDeLaSaisie(c.portee)) : undefined;
  return (
    <Panneau
      ouvert={ouvert}
      onFermer={c.fermer}
      titre={titreDuPanneau(c)}
      intro={intro}
      verrouille={c.enCours}
      pied={
        <div className="flex flex-col gap-2">
          <Pied c={c} dansLaColonne={false} />
          {c.phase === "saisie" && onRevenirAuPoste && (
            <Bouton large variante="discret" taille="compacte" onClick={onRevenirAuPoste}>
              Revenir au poste
            </Bouton>
          )}
        </div>
      }
    >
      <div className="pb-2">
        <Corps c={c} />
      </div>
    </Panneau>
  );
}

/**
 * Sur ordinateur large : la carte « Modifier avec l'IA » de la colonne de droite, sous le total. La demande s'y écrit ; le
 * travail, la question et le total de la relecture s'y lisent ; les changements d'une demande sur tout le devis prennent la
 * place de la liste des postes (CarteRelectureColonne).
 */
export function CarteConsigneColonne({ c }: { c: Consigne }) {
  const e = c.etat;
  // Un poste ou des ajouts : la relecture est dans le panneau ; la carte dit seulement qu'elle attend.
  const ailleurs = c.phase === "relecture" && !c.dansLaColonne && e.etat === "prete";
  // La saisie d'un poste ou d'ajouts vit dans son panneau : la carte garde la demande sur tout le devis.
  const saisieAilleurs = c.phase === "saisie" && c.entree.sorte !== "devis";
  return (
    <Carte titre="Modifier avec l'IA" id="consigne-colonne-carte" className="scroll-mt-4">
      <div className="flex flex-col gap-3.5 px-[18px] pt-1 pb-3">
        {ailleurs ? (
          <>
            <BlocDemande libelle={libelleDeLaDemande(e.proposition.portee)} texte={e.proposition.consigne} />
            <p className="text-titre-carte font-bold">{resumeDesChangements(e.proposition.changements)}</p>
            <Bouton large onClick={c.voir}>
              Voir les changements
            </Bouton>
          </>
        ) : c.phase === "relecture" && e.etat === "prete" ? (
          <>
            <EnTeteRelecture c={c} proposition={e.proposition} />
            <PiedRelecture c={c} proposition={e.proposition} />
          </>
        ) : saisieAilleurs ? (
          <p className="text-courant text-encre-2">{titreDeLaSaisie(c.portee)} : la demande s&apos;écrit dans le panneau ouvert.</p>
        ) : (
          <>
            <Corps c={c} compacte />
            <Pied c={c} dansLaColonne />
          </>
        )}
      </div>
    </Carte>
  );
}

/** Sur ordinateur large, une demande sur tout le devis : ses changements à la place de la liste des postes. */
export function CarteRelectureColonne({ c }: { c: Consigne }) {
  const e = c.etat;
  if (!(c.dansLaColonne && c.phase === "relecture" && e.etat === "prete")) return null;
  const n = e.proposition.changements.length;
  return (
    <Carte titre="Ce que l'IA propose" compteur={`${n} ${n === 1 ? "changement" : "changements"}`}>
      <p className="px-[18px] pb-3 text-second text-encre-2">Rien ne change tant que vous n&apos;avez pas appliqué. Les postes du devis reviennent ici ensuite.</p>
      <div className="px-3 pb-2">
        <ListeDesChangements c={c} proposition={e.proposition} />
      </div>
    </Carte>
  );
}
