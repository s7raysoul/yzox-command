"use client";

import { Archive, Check, MessageCircle, FileSignature, FileUp, PenLine, ChevronRight, CircleAlert, Contact, Copy, Ellipsis, Eye, FileDown, FileSpreadsheet, LoaderCircle, Lock, MapPin, Phone, Plus, Repeat, Share2, Sparkles, Trash2, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { questionAuRetour } from "./relance-retour";
import { garderLeRetrait, oublierLeRetrait, retraitGarde } from "./relance-retrait";
import { phraseRelanceRetiree } from "./relance-vue";
import { arreterLaLecture, copierLeDevis, ignorerLaQuestion, reprendreLeDevisApresEchec, preparerLaRelance, proposerLEnvoi, remettreLePoste, repondreALaQuestion, retirerLePoste } from "@/app/(app)/_devis/actions";
import { ESTCOURRIEL } from "./envoi-vues";
import { CarteQuestions, titreQuestions, VueQuestions } from "./questions-vue";
import { auReseau } from "@/lib/au-reseau";
import { noterLaPerte } from "@/app/(app)/_devis/perte";
import { deleteQuote } from "@/app/(app)/_devis/devis-actions";
import { RappelDuDevis } from "./rappel-devis";
import { CarteLecture, PREPARATION_ARRETEE, raisonDeLaPreparation } from "./lecture-vue";
import { CarteSignature } from "./signature-vue";
import { SuiviLecture } from "./suivi-lecture-client";
import { formatAmount } from "@/estimates/numbers";
import { longDate } from "@/lib/format";
import { BarreActions } from "@/kit/barre-actions";
import { Bouton, BoutonLien, BoutonRond } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { Champ, ZoneTexte } from "@/kit/champ";
import { cn } from "@/kit/cn";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { useMessage } from "@/kit/message";
import { Option, OptionLien, Panneau } from "@/kit/panneau";
import { Pastille } from "@/kit/pastille";
import { Repli } from "@/kit/repli";
import { nomDuClient } from "@/quotes/ecriture";
import { chantierEcrit } from "@/quotes/chantier-ecrit";
import { lienTelephone, motEnvoiAConfirmer, MOTS_ETAT, phrasePerdu, remarqueLisible } from "@/quotes/etat-devis";
import type { EtatDuDevis as EtatDevis } from "@/quotes/par-etat";
import { enregistrerLeDevis } from "./actions";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import { annulerApresEnregistrement, LE_CLIENT_NE_LIRA_PAS, phraseRenvoi, LECTURE_EN_COURS, PREPARATION_EN_COURS, lignePdf, repriseDeLEnvoi, retourDuDevis, vueDEnvoi } from "./cle";
import { doitRelire, Enregistreur, type EtatEnregistrement } from "./enregistreur";
import { depuisLaProposition, remplirLEmail, type Proposition, type SaisieEmail } from "./email-propose";
import { PanneauPoste } from "./panneau-poste";
import { aEnregistrer, depuisServeur, lu, parUnite, photoInitiale, posteVide, probleme, questionOuverte, quantiteEnClair, totalLigne, totaux, type Client, type Poste } from "./postes";
import { BandeauEnSuspens, CarteChezLeClient, PanneauRedonnerLien, PanneauEnvoi, PanneauPrixManquant, PanneauRelance, premierSansPrix, RAISONS_ABANDON, useAbandon } from "./envoi";
import { PanneauRattacher } from "@/app/(app)/_carnet/rattacher";
import { AutresEntreprises, DebutDesTravaux, LieuDesTravaux, PanneauJoindrePlans, PanneauSignePapier, RepliSuivi } from "./suivi";
import { CartePourCeDevis, PanneauPourCeDevis, type Executer, type PartiePourCeDevis } from "./pour-ce-devis";
import type { DevisServeur, EnvoiServeur } from "./types";
import type { EtatConsigne } from "@/quotes/consigne-serveur";
import { disponibiliteIA, vueDeLEtat } from "./consigne-ecran";
import { BoutonIA, OptionIA } from "./bouton-ia";
import { useConsigne, useEcranLarge } from "./consigne-etat";
import { CarteConsigneColonne, CarteEtatConsigne, CarteRelectureColonne, LigneRevenir, PanneauConsigne } from "./consigne-vue";

// La page d'un devis (lot 5, maquette écrans 11, 14, 14b, 15) : de haut en bas le client, l'état, les postes, ce que l'IA a
// compris, le client et le chantier ; le total vit dans la barre du bas, à côté de « Envoyer au client ». Plus de bouton
// « Enregistrer » : chaque changement s'enregistre seul (saveQuote, version relue), « Enregistré » le dit en haut.

/** Sur un écran large, la barre suit la colonne de la page (760 px), comme sur la page d'un chantier. */
const COLONNE =
  "min-[760px]:right-[calc(50%-380px)] min-[760px]:left-[calc(50%-380px)] min-[760px]:px-4! lg:right-[calc((100%-var(--menu-largeur)-760px)/2)] lg:left-[calc(var(--menu-largeur)+(100%-var(--menu-largeur)-760px)/2)]";


/** Le rail du devis : à finir, envoyé, signé (ou perdu à sa place). */
function RailDevis({ etat, envoye }: { etat: EtatDevis; envoye: boolean }) {
  // Un devis abandonné avant tout envoi n'a jamais été « Envoyé » : son fil va d'« À finir » à « Perdu », sans étape cochée à tort.
  const sansEnvoi = etat === "perdu" && !envoye;
  const etapes = sansEnvoi ? ["À finir", "Perdu"] : ["À finir", "Envoyé", etat === "perdu" ? "Perdu" : "Signé"];
  const rang = etat === "a_finir" ? 0 : etat === "envoye" || etat === "a_relancer" ? 1 : etapes.length - 1;
  return (
    <ol className="relative mx-6 mt-3 flex justify-between" aria-label="Où en est le devis">
      <span aria-hidden className="absolute top-[15px] right-8 left-8 h-0.5 bg-carte-2" />
      {etapes.map((t, i) => (
        <li key={t} aria-current={i === rang ? "step" : undefined} className={cn("relative flex w-20 flex-col items-center gap-1.5 text-second font-semibold", i === rang ? "text-encre" : "text-encre-2")}>
          <span
            aria-hidden
            className={cn("grid size-[30px] place-items-center rounded-full", i < rang ? "bg-action-douce text-action-texte" : i === rang ? "bg-encre" : "bg-carte-2")}
          >
            {i < rang ? <Check className="size-4 stroke-[2.6]" /> : i === rang ? <span className="size-2.5 rounded-full bg-fond" /> : null}
          </span>
          {t}
        </li>
      ))}
    </ol>
  );
}

export function EcranDevis({
  devis,
  envoi,
  consigne: consigneLue = { etat: "aucune" },
  nouveau,
  ouvrirRelance = false,
  ouvrirPlans = false,
  depuis = null,
}: {
  devis: DevisServeur;
  envoi: EnvoiServeur;
  /** « Modifier avec l'IA » : la dernière demande de ce devis, lue par la page (deux lectures de tables). */
  consigne?: EtatConsigne;
  nouveau: boolean;
  ouvrirRelance?: boolean;
  /** « Joindre les plans à nouveau » après un échec : la feuille des plans s'ouvre (?plans=1). */
  ouvrirPlans?: boolean;
  /** D'où l'on vient (lienDuDevis(id, depuis)) : le rond retour y ramène. */
  depuis?: string | null;
}) {
  const router = useRouter();
  const montrer = useMessage();
  // L'état vient du serveur (la règle unique des devis, par-etat.ts) : la page ne le recalcule pas.
  const { etat, modifie } = devis;
  // Un e-mail en route ou jamais confirmé : rien ne change tant que « Est-il parti ? » n'a pas sa réponse.
  // Une signature du client, quelle que soit la version, verrouille aussi (le serveur refuse : garde-envoi.ts, estSigne).
  const verrouille = etat === "signe" || etat === "perdu" || devis.acceptedAt !== null || devis.status !== "done" || envoi.enSuspens !== null;
  // Chez le client, pas signé : la première correction de ce qu'il voit demande d'abord (corriger-envoye.ts).
  const parti = devis.avertissement !== null && !verrouille;

  const [postes, setPostes] = useState<Poste[]>(() => depuisServeur(devis.postes));
  const [client, setClient] = useState<Client>(devis.client);
  const [titre, setTitre] = useState(devis.titre);
  const [enregistrement, setEnregistrement] = useState<EtatEnregistrement>({ sorte: "enregistre" });
  const [ouvert, setOuvert] = useState<{ cle: string; prix: boolean } | null>(null);
  // Le refus après coup d'un geste sur la relance (la phrase du serveur) : dit si elle disparaît de la page relue. La page
  // relue remonte cet écran (sa clé suit la relance) : le refus gardé (relance-retrait.ts) rouvre alors le panneau et le dit.
  const [retraitRelance, setRetraitRelance] = useState<string | null>(() => (envoi.relance ? null : retraitGarde(devis.id)));
  useEffect(() => oublierLeRetrait(devis.id), [devis.id]);
  function relanceRetiree(refus: string) {
    setRetraitRelance(refus);
    garderLeRetrait(devis.id, refus);
  }
  // La ligne de « Pour ce devis » touchée : le panneau s'ouvre sur sa partie (G10).
  const [partiePourCeDevis, setPartiePourCeDevis] = useState<PartiePourCeDevis>("rabais");
  const [panneau, setPanneau] = useState<null | "client" | "menu" | "supprimer" | "envoi" | "prix" | "relance" | "abandon" | "pour_ce_devis" | "rattacher" | "lien" | "papier" | "plans" | "questions">(
    (ouvrirRelance && envoi.relance) || retraitRelance ? "relance" : ouvrirPlans && devis.status === "done" ? "plans" : null,
  );
  // La relance ouverte dans la messagerie, puis l'appli rouverte ou la page rechargée : « est-elle partie ? » est reposée
  // (relance-retour.ts, stockage de l'onglet), pour qu'elle ne parte pas deux fois sans le savoir.
  const [retourRelance, setRetourRelance] = useState(false);
  const verifierLeRetour = useEffectEvent(() => {
    const r = envoi.relance;
    if (document.visibilityState !== "visible" || !r || r.enSuspens || retourRelance) return;
    if (!questionAuRetour(r.id)) return;
    setRetourRelance(true);
    setPanneau("relance");
  });
  useEffect(() => {
    const surChangement = () => verifierLeRetour();
    // Au chargement aussi (la messagerie a pu recharger la page) ; après coup, pour ne pas écrire pendant l'hydratation.
    const minuteur = window.setTimeout(surChangement, 0);
    document.addEventListener("visibilitychange", surChangement);
    window.addEventListener("focus", surChangement);
    return () => {
      window.clearTimeout(minuteur);
      document.removeEventListener("visibilitychange", surChangement);
      window.removeEventListener("focus", surChangement);
    };
  }, []);
  const abandon = useAbandon(devis);
  // L'e-mail proposé à la dernière ouverture du panneau d'envoi, et ce que le patron y a tapé (relecture B2).
  const memoireEmail = useRef<{ propose: Proposition; saisi: SaisieEmail } | null>(null);
  const [email, setEmail] = useState<{ saisi: SaisieEmail; avis: string | null; ouverture: number; vue: "maniere" | "email" | "lien" | "main_propre"; corrige: boolean } | null>(null);
  // La version d'avant un geste sur le prix manquant lancé par l'envoi : l'envoi reprend quand la page a relu la suivante.
  const repriseApres = useRef<number | null>(null);
  // La fiche du client ouverte par « Pas de chantier indiqué » : elle s'ouvre sur le champ du chantier.
  const [versLeChantier, setVersLeChantier] = useState(false);
  const [refusRelance, setRefusRelance] = useState<{ texte: string; telephone: string | null } | null>(null);
  const [raison, setRaison] = useState<string | null>(null);
  // Un devis parti : la première correction demande d'abord (choix 2 A du patron) ; la réponse vaut pour la page ouverte.
  const [correctionAcceptee, setCorrectionAcceptee] = useState(false);
  const correctionRef = useRef(false);
  const [aFaireApres, setAFaireApres] = useState<null | (() => void)>(null);
  // Renvoyé (une nouvelle version chez le client) : la prochaine correction demande de nouveau.
  const [envoiVu, setEnvoiVu] = useState(devis.sentVersion);
  if (envoiVu !== devis.sentVersion) {
    setEnvoiVu(devis.sentVersion);
    setCorrectionAcceptee(false);
  }
  useEffect(() => {
    correctionRef.current = correctionAcceptee;
  }, [correctionAcceptee]);
  // L'avertissement rendu par le serveur (aConfirmer) ; sans lui, celui lu au chargement (devis.avertissement).
  const [texteAvertissement, setTexteAvertissement] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  // « Arrêter la lecture » touché : la carte demande d'abord (les plans sont effacés).
  const [arretDemande, setArretDemande] = useState(false);

  // L'enregistrement tout seul (enregistreur.ts, testé) : un court instant après un changement, ou tout de suite en quittant
  // la page, en fermant un panneau, avant le menu « ⋯ », l'envoi, le PDF, l'Excel ou une copie.
  const etatRef = useRef({ postes, client, titre });
  useEffect(() => {
    etatRef.current = { postes, client, titre };
  }, [postes, client, titre]);
  const [photo, setPhoto] = useState(() => photoInitiale(postes, client, titre));
  const [enr] = useState(() => {
    const e: Enregistreur = new Enregistreur({
        version: devis.version,
        photo: photoInitiale(depuisServeur(devis.postes), devis.client, devis.titre),
        empreinte: devis.empreinte,
        envoyer: (version, charge, confirme, empreinte) => {
          const fd = new FormData();
          fd.set("version", String(version));
          if (empreinte) fd.set("empreinte", empreinte);
          if (confirme) fd.set("confirme_correction", "1");
          for (const [k, v] of Object.entries(charge.champs)) fd.set(k, v);
          fd.set("positions", JSON.stringify(charge.positions));
          return enregistrerLeDevis(devis.id, fd);
        },
        surEtat: (x) => {
          setEnregistrement(x);
          // « Devis chez le client » (aConfirmer) : la feuille demande, puis l'enregistrement repart confirmé.
          if (x.sorte === "a_confirmer") {
            setTexteAvertissement(x.texte);
            setAFaireApres(() => () => {
              setCorrectionAcceptee(true);
              e.confirmer();
            });
          }
        },
        surEcrit: ({ photo: p, cles, avis }) => {
          setPhoto(p);
          // Un champ refusé par le serveur (le reste est enregistré) : le dire, sans bloquer.
          if (avis) montrer(avis);
          // Les postes envoyés prennent leur rang dans la version écrite ; un poste neuf incomplet attend toujours.
          setPostes((liste) => liste.map((x) => (cles.includes(x.cle) ? { ...x, origin: cles.indexOf(x.cle) } : x)));
        },
      });
    return e;
  });
  useEffect(() => {
    enr.brancher(() => etatRef.current);
  }, [enr]);
  /** Enregistre tout de suite ; true quand tout est enregistré (sinon l'indicateur dit pourquoi). */
  const enregistrerMaintenant = useCallback(() => enr.maintenant(), [enr]);

  useEffect(() => {
    enr.accepterLesCorrections(correctionAcceptee);
  }, [correctionAcceptee, enr]);

  // La page relue repart des données lues (relecture B1) : après un geste du serveur (nouvelle version), quand la lecture des
  // plans finit ou commence (statut), ou sur demande (bibliothèque). Jamais pendant un enregistrement en route.
  const [statutVu, setStatutVu] = useState(devis.status);
  const forcer = useRef(false);
  const relire = useCallback(() => {
    if (!doitRelire({ versionLue: devis.version, versionEcran: enr.version, statutLu: devis.status, statutEcran: statutVu, forcer: forcer.current, enVol: enregistrement.sorte === "en_cours" })) return;
    forcer.current = false;
    const ps = depuisServeur(devis.postes);
    const p = photoInitiale(ps, devis.client, devis.titre);
    enr.reprendre(devis.version, p, devis.empreinte);
    setStatutVu(devis.status);
    setPostes(ps);
    setClient(devis.client);
    setTitre(devis.titre);
    setPhoto(p);
    setOuvert(null);
  }, [devis.version, devis.status, devis.postes, devis.client, devis.titre, devis.empreinte, statutVu, enr, enregistrement.sorte]);
  useEffect(() => {
    relire();
  }, [relire]);

  // Un changement à l'écran : l'enregistrement part un court instant plus tard.
  useEffect(() => {
    if (verrouille) return;
    if (enr.aEnregistrer()) enr.changer();
  }, [postes, client, titre, verrouille, enr]);

  // En quittant la page (« ← », menu, autre onglet) : enregistrer tout de suite. Un rechargement avec un changement pas
  // encore parti, ou un poste neuf commencé mais incomplet, demande d'abord.
  useEffect(() => {
    const cache = () => {
      if (document.visibilityState === "hidden") void enr.maintenant();
    };
    const commence = () => etatRef.current.postes.findIndex((p) => p.origin === null && (p.designation.trim() || p.quantite.trim() || p.prix.trim()) && probleme(p) !== null);
    const avant = (e: BeforeUnloadEvent) => {
      // Lu avant de lancer l'enregistrement : une fois lancé, il est « en route » le temps d'un tour, même sans rien à
      // envoyer, et la question « Quitter la page ? » se poserait à chaque départ.
      const aPerdre = !enr.toutEnregistre() || commence() >= 0;
      void enr.maintenant();
      if (aPerdre) e.preventDefault();
    };
    // Un lien de l'application (« ← », menu) avec un poste neuf commencé mais incomplet : il ne peut pas s'enregistrer, on
    // demande avant de le perdre.
    const lien = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a || (a as HTMLAnchorElement).target === "_blank" || e.defaultPrevented) return;
      const i = commence();
      if (i < 0) return;
      if (!window.confirm(`Le poste ${i + 1} n'est pas complet : il ne peut pas s'enregistrer et sera perdu si vous quittez. Quitter quand même ?`)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener("visibilitychange", cache);
    window.addEventListener("beforeunload", avant);
    document.addEventListener("click", lien, true);
    return () => {
      document.removeEventListener("visibilitychange", cache);
      window.removeEventListener("beforeunload", avant);
      document.removeEventListener("click", lien, true);
      // La page quittée dans l'application : ce qui n'est pas encore parti part maintenant ; s'il échoue, la page n'est plus là
      // pour le dire : un mot dans la session du navigateur, dit par la page suivante (PerteDite).
      void enr.maintenant().then((ok) => {
        if (!ok && enr.aEnregistrer()) noterLaPerte(window.sessionStorage, { id: devis.id, numero: devis.numero });
      });
    };
  }, [enr, devis.id, devis.numero]);

  /** Toute modification passe ici : un devis parti demande d'abord (le lien du client ne vaudra plus). */
  function modifier(geste: () => void) {
    if (verrouille) return;
    if (parti && !correctionAcceptee) {
      setAFaireApres(() => geste);
      return;
    }
    geste();
  }

  const changerPoste = (cle: string, patch: Partial<Poste>) =>
    modifier(() => setPostes((liste) => liste.map((p) => (p.cle === cle ? { ...p, ...patch, modifie: p.modifie || "designation" in patch || "prix" in patch || "quantite" in patch || "unite" in patch } : p))));
  const deplacer = (cle: string, sens: -1 | 1) =>
    modifier(() =>
      setPostes((liste) => {
        const i = liste.findIndex((p) => p.cle === cle);
        const j = i + sens;
        if (i < 0 || j < 0 || j >= liste.length) return liste;
        const copie = [...liste];
        [copie[i], copie[j]] = [copie[j], copie[i]];
        return copie;
      }),
    );
  const ajouter = () =>
    modifier(() => {
      // Un poste neuf encore vide n'en appelle pas un autre : on y retourne (jamais une pile de postes vides).
      const vide = etatRef.current.postes.find((p) => p.origin === null && !p.designation.trim() && !p.quantite.trim() && !p.prix.trim());
      if (vide) return setOuvert({ cle: vide.cle, prix: false });
      // Le poste neuf reprend l'unité du dernier poste (souvent la même d'un poste à l'autre) : un appui de moins.
      const dernier = etatRef.current.postes.at(-1);
      const p = { ...posteVide(), unite: dernier?.unite ?? "", uniteReprise: Boolean(dernier?.unite) };
      setPostes((liste) => [...liste, p]);
      setOuvert({ cle: p.cle, prix: false });
    });

  /** Fermer le panneau d'un poste : un poste neuf resté vide s'en va, un poste commencé mais incomplet le dit ; tout part. */
  const fermerLePoste = () => {
    const p = ouvert ? etatRef.current.postes.find((x) => x.cle === ouvert.cle) : null;
    setOuvert(null);
    if (p && p.origin === null) {
      if (!p.designation.trim() && !p.quantite.trim() && !p.prix.trim()) setPostes((liste) => liste.filter((x) => x.cle !== p.cle));
      else if (probleme(p)) montrer(`Ce poste n'est pas encore enregistré : ${probleme(p)!.charAt(0).toLowerCase()}${probleme(p)!.slice(1)}`);
    }
    void enregistrerMaintenant();
  };

  // Devis vide tout juste créé : le premier poste s'ouvre, curseur dans la désignation.
  const premier = useRef(false);
  useEffect(() => {
    if (nouveau && !premier.current && postes.length === 0 && !verrouille) {
      premier.current = true;
      ajouter();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Lance une action du serveur qui corrige le devis. Chez le client, le serveur répond `aConfirmer` avec l'avertissement :
   * la feuille « Ce devis est chez le client » s'ouvre, et « Corriger, puis le renvoyer » relance la même action confirmée.
   * Rend l'erreur à dire sur place, sinon null.
   */
  const executer: Executer = async (action, succes) => {
    const r = await auReseau(() => action(correctionRef.current));
    if (r.aConfirmer) {
      setTexteAvertissement(r.error ?? null);
      setAFaireApres(() => () => {
        // La seconde tentative (confirmée) passe aussi par auReseau : une coupure à ce moment se dit, comme la première.
        void auReseau(() => action(true)).then((r2) => (r2.error ? montrer(r2.error) : succes(r2)));
      });
      return null;
    }
    if (r.error) return r.error;
    succes(r);
    return null;
  };

  /**
   * Répondre à une question de l'IA (choix : la réponse touchée ; null : « Je ne sais pas ») : tout enregistré d'abord, puis le
   * rang du poste dans la version écrite ; chez le client, l'avertissement d'abord (executer).
   */
  const repondre = (cle: string, choix: number | null) =>
    // Une réponse change le poste (ce que voit le client) : un devis parti demande d'abord. Écarter la question ne change rien
    // chez le client : pas de confirmation.
    (choix === null ? (geste: () => void) => !verrouille && geste() : modifier)(() =>
      apresEnregistrement(() => {
        const p = etatRef.current.postes.find((x) => x.cle === cle);
        if (!p || p.origin === null) return;
        const poste = p.origin;
        const fermerSiDerniere = () => {
          // Le panneau des questions reste ouvert pour la suivante ; il se referme après la dernière.
          if (etatRef.current.postes.filter((x) => questionOuverte(x)).length <= 1) setPanneau(null);
        };
        if (choix === null) {
          // « Je ne sais pas » : rien de ce que voit le client ne change, jamais « Ce devis est chez le client ». La question
          // quitte le poste tout de suite, la page garde la version et l'empreinte rendues (pas de rechargement).
          demarrer(async () => {
            const r = await auReseau(() => ignorerLaQuestion(devis.id, { version: enr.version, poste }));
            if (r.error) return montrer(r.error);
            enr.ecritAilleurs(r);
            const rang = typeof r.poste === "number" ? r.poste : poste;
            fermerSiDerniere();
            setPostes((liste) => liste.map((x) => (x.origin === rang ? { ...x, question: null } : x)));
            montrer(r.message ?? "Question écartée.");
          });
          return;
        }
        demarrer(async () => {
          const e = await executer(
            (confirme) => auReseau(() => repondreALaQuestion(devis.id, { version: enr.version, poste, choix, confirmeCorrection: confirme })),
            (r) => {
              fermerSiDerniere();
              montrer(r.message ?? "Réponse enregistrée.", { suivre: true });
              router.refresh();
            },
          );
          if (e) montrer(e);
        });
      }),
    );

  /**
   * Retirer un poste écrit : retirerLePoste (tout enregistré avant, le rang dans la version écrite ; chez le client,
   * l'avertissement d'abord). « Annuler » le remet tel qu'il était (remettreLePoste : même place, son article de la
   * bibliothèque, sa marque « lu par l'IA », sa question) ; refusé si le devis a changé depuis, et le message le dit.
   */
  const retirerUnPoste = (cle: string) =>
    apresEnregistrement(() => {
      const p = etatRef.current.postes.find((x) => x.cle === cle);
      if (!p || p.origin === null) return;
      const poste = p.origin;
      demarrer(async () => {
        const e = await executer(
          (confirme) => auReseau(() => retirerLePoste(devis.id, { version: enr.version, poste, confirmeCorrection: confirme })),
          (r) => {
            const annulation = (r as { annulation?: string }).annulation;
            router.refresh();
            montrer(
              r.message ?? "Poste retiré du devis.",
              annulation
                ? {
                    // Après l'enregistrement en route (annulerApresEnregistrement) : jamais croisé avec une frappe ; s'il échoue,
                    // le message dit pourquoi le poste n'est pas revenu.
                    annuler: async () => {
                      const u = await annulerApresEnregistrement({
                        enregistrer: enregistrerMaintenant,
                        remettre: () => auReseau(() => remettreLePoste(devis.id, { annulation, confirmeCorrection: correctionRef.current })),
                        raison: () => ("texte" in enr.etat ? enr.etat.texte : null),
                      });
                      router.refresh();
                      return u;
                    },
                  }
                : undefined,
            );
          },
        );
        if (e) montrer(e);
      });
    });

  /** « Arrêter la lecture » (confirmé) : le devis redevient prêt, ses postes restent, les plans sont effacés. */
  const arreterLaLectureEnCours = () =>
    demarrer(async () => {
      const r = await auReseau(() => arreterLaLecture(devis.id));
      setArretDemande(false);
      if (r.error) return montrer(r.error);
      // Pendant la préparation, le devis est neuf et vide : le message le dit (pas « vos postes restent »).
      apres(devis.lecture.preparation ? PREPARATION_ARRETEE : (r.message ?? "Lecture arrêtée."));
    });

  /**
   * Après un échec ou une interruption : le devis repris (reprendreLeDevisApresEchec), puis la feuille des plans ouverte
   * (?plans=1) ou le premier poste à taper (?nouveau=1). « Garder mes postes » (plans joints illisibles) le reprend seulement.
   */
  const reprendreLaLecture = (suite: "plans" | "taper") =>
    demarrer(async () => {
      const r = await auReseau(() => reprendreLeDevisApresEchec(devis.id));
      if (r.error) return montrer(r.error);
      montrer(r.message ?? "Le devis est de nouveau prêt.", { suivre: true });
      const garder = suite === "taper" && devis.lecture.etat === "echec_plans_joints";
      router.replace(garder ? lienDuDevis(devis.id) : `${lienDuDevis(devis.id)}?${suite === "plans" ? "plans=1" : "nouveau=1"}`);
      router.refresh();
    });

  /** Après un geste qui change le devis sur le serveur (envoi, prix, relance) : le message, puis la page relue. */
  const apres = (message: string) => {
    setPanneau(null);
    montrer(message, { suivre: true });
    router.refresh();
  };

  /** Ce qui empêche d'avancer tant que le devis n'est pas enregistré, dit avec les mots de l'indicateur. */
  const pasEnregistre = () =>
    montrer(enregistrement.sorte === "a_corriger" || enregistrement.sorte === "erreur" || enregistrement.sorte === "conflit" ? enregistrement.texte : "Un instant : le devis s'enregistre.");

  /**
   * PDF et Excel : la fenêtre s'ouvre tout de suite (sinon le navigateur la bloque), et reçoit le fichier une fois tout
   * enregistré ; sinon elle se referme et l'écran dit pourquoi.
   */
  const ouvrirApresEnregistrement = (adresse: string) => {
    const fenetre = window.open("", "_blank");
    void enregistrerMaintenant().then((ok) => {
      if (ok && fenetre) fenetre.location.href = adresse;
      else if (ok) window.location.href = adresse;
      else {
        fenetre?.close();
        pasEnregistre();
      }
    });
  };

  /**
   * Attend que tout soit enregistré, puis fait le geste ; sinon dit pourquoi (une écriture à part partirait d'une vieille
   * version) : par un message, ou par `refus` (l'état de l'enregistrement), qui le dit là où le patron regarde (un panneau).
   */
  const apresEnregistrement = (geste: () => void, refus?: (e: EtatEnregistrement) => void) =>
    void enregistrerMaintenant().then((ok) => (ok ? geste() : refus ? refus(enr.etat) : pasEnregistre()));

  // « Modifier avec l'IA » (maquette acceptée le 25.11.2026) : tout le devis, un poste, ou des postes à ajouter. Rien n'est écrit
  // avant « Appliquer » ; la demande part après l'enregistrement de ce qui ne l'est pas encore (apresEnregistrement).
  const large = useEcranLarge();
  const dispoIA = disponibiliteIA({
    etat,
    signe: devis.acceptedAt !== null || devis.signePapierLe !== null,
    status: devis.status,
    enSuspens: envoi.enSuspens !== null,
    nombrePostes: postes.filter((p) => p.origin !== null).length,
  });
  const ia = useConsigne({
    quoteId: devis.id,
    initiale: consigneLue,
    postes: devis.postes,
    version: () => enr.version,
    // Lue au rendu : elle avance au rendu qui suit la relecture de la page (postes relus posés), ce qui relance une demande
    // refusée parce que le devis avait été enregistré dans un autre onglet.
    versionEcran: enr.version,
    apresEnregistrement,
    executer,
    relire: () => router.refresh(),
    correction: () => correctionRef.current,
    rangDuPoste: (cle) => etatRef.current.postes.find((x) => x.cle === cle)?.origin ?? null,
    designationAuRang: (rang) => etatRef.current.postes.find((x) => x.origin === rang)?.designation ?? null,
    cleAuRang: (rang) => etatRef.current.postes.find((x) => x.origin === rang)?.cle ?? null,
    large,
  });
  /** La carte « Modifier avec l'IA » de la colonne de droite (ordinateur large), amenée en vue. */
  const montrerLaColonne = () => {
    const carte = document.getElementById("consigne-colonne-carte");
    carte?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  /** « Modifier avec l'IA » (tout le devis) : le panneau ; sur ordinateur large, la carte de la colonne de droite. */
  const modifierAvecLIA = () => {
    ia.ouvrir({ sorte: "devis" });
    if (large) {
      montrerLaColonne();
      document.getElementById("consigne-colonne")?.focus({ preventScroll: true });
    }
  };
  /**
   * « Ajouter avec l'IA », « Changer ce poste avec l'IA » : le panneau. Sur ordinateur large, une demande sur tout le devis qui
   * attend vit dans la colonne de droite : on l'y montre, avec sa phrase (une proposition attend déjà…).
   */
  const ouvrirLIA = (e: Parameters<typeof ia.ouvrir>[0]) => {
    const avis = ia.ouvrir(e);
    // La vue de la demande qui attend : une demande venue de « Ajouter avec l'IA » (tout le devis) vit dans le panneau.
    if (large && avis && vueDeLEtat(ia.etat)?.sorte === "devis") montrerLaColonne();
  };
  // Le poste d'où l'on a ouvert « Changer ce poste avec l'IA » : « Revenir au poste » y ramène.
  const [posteDeLIA, setPosteDeLIA] = useState<string | null>(null);

  /**
   * « Envoyer au client » : chaque poste complet, tout enregistré (l'enregistrement part tout de suite), puis le prix manquant
   * d'abord, sinon la manière, avec l'e-mail refait du devis tel qu'il est maintenant (relecture B2).
   */
  function envoyer() {
    const incomplet = postes.find((p) => probleme(p) !== null);
    if (incomplet) {
      montrer(`Le poste ${postes.indexOf(incomplet) + 1} n'est pas complet : ${probleme(incomplet)!.charAt(0).toLowerCase()}${probleme(incomplet)!.slice(1)}`);
      setOuvert({ cle: incomplet.cle, prix: false });
      return;
    }
    if (postes.every((p) => p.option)) return montrer(postes.length === 0 ? "Ce devis n'a encore aucun poste : ajoutez-en un avant de l'envoyer." : "Ce devis n'a que des options : ajoutez au moins un poste au devis de base avant de l'envoyer.");
    apresEnregistrement(() => {
      if (premierSansPrix(postes)) return setPanneau("prix");
      demarrer(async () => {
        // La proposition relue dans la base à ce moment-là (proposerLEnvoi) : montant, destinataire et date du moment.
        const r = await auReseau(() => proposerLEnvoi(devis.id));
        if (!("proposition" in r) || !r.proposition) return montrer(r.error ?? "La proposition d'envoi n'a pas pu être lue. Réessayez.");
        const nouveau = depuisLaProposition(r.proposition);
        const rempli = remplirLEmail(memoireEmail.current, nouveau);
        memoireEmail.current = { propose: nouveau, saisi: rempli.saisi };
        // La manière proposée d'office (vueDEnvoi) : un renvoi reprend celle du dernier envoi ; sinon l'e-mail quand il est réglé
        // et que le client a une adresse valable (un appui de moins). « Autre manière » ramène au choix ; le dernier bouton
        // (« Envoyer l'e-mail », « Créer le lien », « Je l'ai remis ») reste la confirmation.
        const vue = vueDEnvoi({ renvoi: modifie, dernierEnvoi: devis.sentChannel, expediteur: Boolean(envoi.expediteur), emailValable: ESTCOURRIEL.test(rempli.saisi.a.trim()) });
        // « Corrigé » (texte du lien) : lu par le serveur à l'ouverture de l'envoi, d'après le contenu (proposition.corrige).
        const corrige = r.proposition.corrige;
        setEmail((avant) => ({ ...rempli, ouverture: (avant?.ouverture ?? 0) + 1, vue, corrige }));
        setPanneau("envoi");
      });
    });
  }

  // L'envoi reprend après le prix manquant : une fois la version écrite par le geste relue (postes à jour), sans retoucher
  // « Envoyer au client ». Un autre prix manquant rouvre sa feuille ; sinon la manière d'envoyer.
  // En deux temps (vu au navigateur) : la relecture (relire) pose les postes relus dans ce même tour, ils ne sont dans
  // `postes` qu'au rendu suivant ; parti tout de suite, l'envoi lisait encore le poste sans prix et ouvrait une feuille vide.
  const [aReprendre, setAReprendre] = useState(false);
  // Sans liste : relu à chaque rendu, que la page relue arrive avant ou après la fin du geste.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const suite = repriseDeLEnvoi({
      avantLeGeste: repriseApres.current,
      versionLue: devis.version,
      versionEcran: enr.version,
      // Rien touché d'autre entre-temps : aucun panneau ni poste ouvert, aucune saisie en route.
      libre: panneau === null && ouvert === null && enr.toutEnregistre(),
    });
    if (suite === "attendre") return;
    repriseApres.current = null;
    if (suite === "reprendre") setAReprendre(true);
  });
  // Une seule reprise par geste, au rendu qui a les postes relus.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!aReprendre) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- remis à zéro une fois, juste avant l'envoi
    setAReprendre(false);
    envoyer();
  });

  // Une question du client attend (lue par la page : question-attente.ts) : le devis pousse à lui répondre, pas à le relancer.
  const question = devis.question;
  /** « Répondre » de la barre : la réponse s'ouvre dans « Chez le client » (ou, éteinte, le bouton y est montré). */
  const allerALaQuestion = () => {
    // La plus ancienne question qui attend : celle du jour rendu par la page, sinon la première pas traitée.
    const m = envoi.messages.find((x) => x.sorte === "question" && !x.traitee && x.le === question?.le) ?? envoi.messages.find((x) => x.sorte === "question" && !x.traitee);
    if (!m) return;
    const bloc = document.getElementById(`question-${m.id}`);
    bloc?.scrollIntoView({ block: "center", behavior: "smooth" });
    const repondre = bloc?.querySelector<HTMLButtonElement>("button[data-repondre]");
    if (repondre) repondre.click();
    else bloc?.querySelector<HTMLElement>("a, button")?.focus();
  };

  const t = devis.signe ? { net: devis.signe.net, gross: devis.signe.gross, rabais: 0, missing: 0 } : totaux(postes, devis.remise);
  const manquants = postes.filter((p) => !p.option && lu(p).prix === null).length;
  // Vide, ou seulement des options : le serveur refuse l'envoi (YZ018, il partirait à CHF 0.00) ; la barre dit quoi faire.
  const sansPosteDeBase = postes.every((p) => p.option);
  const iaPostes = postes.filter((p) => p.ia);
  // Écran 15 : une question simple par poste, tant qu'elle n'a ni réponse ni quantité changée à la main.
  const questions = postes.flatMap((p, i) => {
    const q = questionOuverte(p);
    return q ? [{ cle: p.cle, rang: i + 1, designation: p.designation, texte: q.texte, choix: q.choix }] : [];
  });
  const remarques = remarqueLisible(devis.remarques);
  // Le nom tel qu'il se lit (sans le tiret ou la virgule restés de l'avis), comme dans les listes.
  const nomLu = nomDuClient(client.nom);
  const nomClient = nomLu || titre.trim() || "Devis";
  // Sous le nom : la commune du chantier (le titre de l'avis est une phrase entière), sinon le chantier tapé.
  // Un chantier qui reprend le nom du client (devis créé sans chantier) ne se répète pas sous le nom.
  const lieu = devis.projet?.commune ?? devis.projet?.titre ?? (nomLu ? chantierEcrit(titre, client.nom) : null);
  const ouvertPoste = ouvert ? postes.find((p) => p.cle === ouvert.cle) ?? null : null;
  const rangOuvert = ouvertPoste ? postes.indexOf(ouvertPoste) + 1 : 0;
  const enregistreTout = enregistrement.sorte === "enregistre" && aEnregistrer(postes, client, titre).photo === photo;
  const retour = retourDuDevis(depuis, devis.projet);

  const phrase = (() => {
    if (devis.status === "processing" && devis.lecture.etat === "en_cours") return devis.lecture.preparation ? PREPARATION_EN_COURS : LECTURE_EN_COURS;
    if (devis.lecture.etat === "interrompue") return devis.lecture.preparation && devis.lecture.titre ? `${devis.lecture.titre}.` : "La lecture des plans a été interrompue.";
    // « Partir des plans » : aucune lecture n'a eu lieu, c'est la préparation qui a échoué (le titre du serveur le dit).
    if (devis.status === "error" && devis.lecture.preparation && devis.lecture.titre)
      return `${devis.lecture.titre} : ${raisonDeLaPreparation(devis.echec)}.`;
    // La raison garde son point (« Plan illisible. ») : un seul point à la fin (vu au navigateur : « illisible.. »).
    if (devis.status === "error") return `La lecture des plans a échoué : ${(devis.echec ?? "erreur inconnue").replace(/[.\s]+$/, "")}.`;
    if (etat === "signe")
      return devis.acceptedAt
        ? `Signé le ${longDate(devis.acceptedAt)}${devis.acceptedName ? ` par ${devis.acceptedName}` : ""}.`
        : devis.signePapierLe
          ? `Signé sur papier le ${longDate(devis.signePapierLe)}${devis.outcomeAmount != null ? `, montant final CHF ${formatAmount(devis.outcomeAmount)} hors TVA` : ""}.`
          : "Noté signé.";
    if (etat === "perdu") return phrasePerdu(Boolean(devis.sentAt), devis.raisonPerte);
    // La voie de l'envoi en suspens dite avec le mot des listes ; la phrase entière et ses réponses sont dans le bandeau.
    if (envoi.enSuspens) return `${motEnvoiAConfirmer(envoi.enSuspens.canal)} : ${envoi.enSuspens.etat === "en_cours" ? "en route, rien ne change d'ici là." : "répondez ci-dessous."}`;
    // La version a avancé depuis l'envoi : le lien du client ne vaut plus. « Corrigé » seulement si le contenu diffère vraiment
    // de ce qu'il a reçu (devis.renvoiCorrige, le contenu) ; une correction annulée ne l'est pas, mais son lien ne vaut plus.
    if (modifie) return phraseRenvoi(devis.renvoiCorrige);
    if (question && (etat === "envoye" || etat === "a_relancer")) return question.phrase;
    // Le client a déjà écrit (question traitée, relance arrivée depuis) : jamais « pas de réponse » (vu au navigateur).
    if (etat === "a_relancer") return envoi.messages.length > 0 ? `Envoyé le ${longDate(devis.sentAt)} : à relancer.` : `Envoyé le ${longDate(devis.sentAt)}, pas de réponse : à relancer.`;
    if (etat === "envoye") return `Envoyé le ${longDate(devis.sentAt)}${devis.viewCount > 0 ? ", ouvert par le client" : ""}.`;
    if (postes.length === 0) return "Pas encore de poste : ajoutez le premier.";
    if (sansPosteDeBase) return "Seulement des options : ajoutez un poste au devis de base pour pouvoir l'envoyer.";
    if (manquants > 0) return `Il manque ${manquants} prix.`;
    return "Prêt à envoyer.";
  })();

  /** Le total (TVA comprise en gros, hors TVA dessous) et le geste de l'état : dans la barre du bas, ou en carte (ordinateur large). */
  const totalEtAction = (forme: "barre" | "carte") => (
    <div className={forme === "barre" ? "flex items-center gap-3 rounded-[30px] bg-barre py-1.5 pr-1.5 pl-4 shadow-flottante" : "flex items-center gap-3 rounded-carte bg-carte py-3 pr-3 pl-[18px] shadow-carte"}>
      {/* Deux lignes sous le total, jamais trois : chaque ligne reste entière, le bouton prend le reste. */}
      <div className="flex-1 leading-tight whitespace-nowrap">
        <p className="text-[20px] font-extrabold">CHF {formatAmount(t.gross)}</p>
        {devis.status === "processing" ? (
          // Écran 13 : pendant la lecture, le montant attend les postes de l'IA.
          <p className="text-second font-semibold text-presse">Les postes arrivent…</p>
        ) : manquants > 0 && etat === "a_finir" ? (
          // Chaque montant dit ce qu'il est : TVA comprise, puis ce qui manque (le hors TVA attend les prix).
          <p className="text-second text-encre-2">
            TVA comprise
            <span className="block font-semibold text-presse">{manquants === 1 ? "Il manque 1 prix" : `Il manque ${manquants} prix`}</span>
          </p>
        ) : (
          <p className="text-second text-encre-2">
            TVA comprise
            <span className="block">{formatAmount(t.net)} hors TVA</span>
          </p>
        )}
      </div>
      <ActionPrincipale
        etat={etat}
        renvoyer={modifie}
        verrouille={verrouille}
        enCours={enCours || abandon.enCours}
        enregistrement={enregistrement.sorte === "en_cours"}
        relance={envoi.relance !== null}
        sansPoste={sansPosteDeBase}
        ajouter={ajouter}
        repondre={question ? allerALaQuestion : null}
        envoyer={envoyer}
        relancer={() => {
          if (envoi.relance) return setPanneau("relance");
          demarrer(async () => {
            const r = await auReseau(() => preparerLaRelance(devis.id));
            // Refusée « après coup » par la base (une course) : sa phrase, et la page se relit, comme les autres refus après coup.
            if (r.error && r.relire) {
              montrer(r.error, { duree: 8000 });
              return router.refresh();
            }
            // Sans e-mail (ou autre refus) : le refus en clair, et « L'appeler » quand son numéro est connu.
            if (r.error) return setRefusRelance({ texte: r.error, telephone: r.telephone ?? client.telephone.trim() ?? null });
            montrer(r.message ?? "La relance est prête : relisez-la avant de l'envoyer.", { suivre: true });
            // La page relue l'ouvre aussitôt (?relance=1).
            router.replace(`/chantiers/devis/${devis.id}?relance=1${depuis ? `&depuis=${encodeURIComponent(depuis)}` : ""}`);
            router.refresh();
          });
        }}
        remettre={!devis.acceptedAt ? abandon.remettre : null}
        copier={() => apresEnregistrement(() => demarrer(() => copier()))}
      />
    </div>
  );

  return (
    <div className="flex flex-col pb-4 xl:w-[min(1200px,calc(100vw-var(--menu-largeur)-56px))] xl:self-center">
      {/* La lecture des plans suivie sans recharger : la page se relit une fois, quand elle finit, échoue ou s'arrête. */}
      {devis.lecture.etat === "en_cours" && <SuiviLecture quoteId={devis.id} preparation={devis.lecture.preparation} />}
      <EnTeteSousPage
        retour={retour}
        titre={`Devis ${devis.numero}`}
        action={
          <BoutonRond
            icone={Ellipsis}
            label="Autres gestes du devis"
            onClick={() => {
              void enregistrerMaintenant();
              setPanneau("menu");
            }}
          />
        }
      />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre [overflow-wrap:anywhere]">{nomClient}</h1>
        <p className="mt-1 text-second text-encre-2">
          Pour <b className="font-bold text-encre">{devis.entreprise}</b>
          {lieu ? ` · ${lieu}` : ""}
        </p>
        {devis.copieDe && (
          <p className="mt-0.5 text-second text-encre-2">
            Copie du devis{" "}
            <a href={lienDuDevis(devis.copieDe.id)} className="font-semibold text-action-texte underline">
              {devis.copieDe.numero}
            </a>
          </p>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <Pastille ton={etat === "a_finir" || etat === "a_relancer" ? "presse" : etat === "perdu" ? "neutre" : "action"} icone={etat === "signe" ? Lock : undefined}>
            {/* Un seul mot par état, partout ; ce qui le retient (« Corrigé, pas encore renvoyé ») est dit juste à côté. */}
            {MOTS_ETAT[etat].un}
          </Pastille>
          <span className="text-courant">{phrase}</span>
          {!verrouille && (
            <IndicateurEnregistrement
              etat={enregistrement}
              onReessayer={() => void enr.maintenant()}
              onRecharger={() => {
                forcer.current = true;
                router.refresh();
              }}
            />
          )}
        </div>
      </div>
      <RailDevis etat={etat} envoye={Boolean(devis.sentAt)} />

      {/* Téléphone : une colonne, dans l'ordre de la maquette (order). Ordinateur large (écran 37) : les postes à gauche ; le total
          et l'envoi, ce qui se passe chez le client, le client et « Pour ce devis » à droite, collés pendant le défilement. */}
      <div className="flex flex-col gap-3.5 px-3 pt-5 xl:grid xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start xl:gap-6 xl:px-5">
        <div className="max-xl:contents xl:flex xl:min-w-0 xl:flex-col xl:gap-3.5">
        <div className="empty:hidden max-xl:order-1 xl:contents">
          {envoi.enSuspens && <BandeauEnSuspens quoteId={devis.id} enSuspens={envoi.enSuspens} apres={apres} />}
        </div>
        <div className="empty:hidden max-xl:order-2 xl:contents">
          {etat === "signe" && (
            <div className="flex items-start gap-3 rounded-carte bg-action-douce px-4 py-3.5 text-courant text-action-texte">
              <Lock aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
              <p>
                <b>Signé, donc verrouillé.</b> Ce devis ne se modifie plus. Pour changer quelque chose, faites-en une copie : le client la signera à nouveau.
              </p>
            </div>
          )}
        </div>
        <div className="empty:hidden max-xl:order-3 xl:contents">
          {/* Un devis signé : la signature (la seule preuve visible d'une signature en ligne), puis le début des travaux, juste sous
              « Signé, donc verrouillé » : c'est ce qu'on vient y chercher (vu au téléphone : ils étaient tout en bas, après le
              client et « Pour ce devis », qui ne se modifient plus). */}
          {etat === "signe" && (
            <div className="flex flex-col gap-3.5">
              <CarteSignature signature={devis.signature} entreprise={devis.entreprise} />
              <DebutDesTravaux devis={devis} />
            </div>
          )}
        </div>
        <div className="empty:hidden max-xl:order-5 xl:contents">
          {/* Écran 13 : la lecture en cours (« Arrêter la lecture »), l'échec ou l'interruption avec leurs deux issues. */}
          <CarteLecture
            etat={devis.lecture.etat}
            phrase={devis.lecture.phrase}
            titre={devis.lecture.titre}
            preparation={devis.lecture.preparation}
            fichiers={devis.fichiers}
            enCours={enCours}
            confirmerArret={arretDemande}
            onArreter={setArretDemande}
            onConfirmerArret={arreterLaLectureEnCours}
            onJoindre={() => reprendreLaLecture("plans")}
            onTaper={() => reprendreLaLecture("taper")}
          />
        </div>
        <div className="empty:hidden max-xl:order-6 xl:contents">
          {/* Ce que l'IA attend (téléphone, panneau fermé), puis « Revenir au devis d'avant » après « Appliquer ». */}
          {!ia.ouvert && dispoIA.sorte !== "absente" && (
            <div className="empty:hidden xl:hidden">
              <CarteEtatConsigne c={ia} />
            </div>
          )}
          <LigneRevenir c={ia} versionEcran={enr.version} />
          {/* Sur ordinateur large, une demande sur tout le devis : ses changements à la place de la liste des postes. */}
          <CarteRelectureColonne c={ia} />
        </div>
        <div className="empty:hidden max-xl:order-6 xl:contents">
          {!(ia.dansLaColonne && ia.phase === "relecture") && (
          <Carte titre="Postes" compteur={postes.length || undefined} className="[&>[data-poste]+[data-poste]]:border-t [&>[data-poste]+[data-poste]]:border-filet">
            <BoutonIA dispo={dispoIA} onClick={modifierAvecLIA} className="px-3 pt-1 pb-2 xl:hidden">
              Modifier avec l&apos;IA
            </BoutonIA>
            {postes.length === 0 && devis.status === "done" && (
              <p className="px-[18px] pb-2 text-courant text-encre-2">Aucun poste. Tapez ou dictez le premier : vos prix de {devis.entreprise} vous sont proposés pendant la frappe.</p>
            )}
            {/* Vu au navigateur : pendant la lecture d'un devis neuf, la carte n'avait que son titre. */}
            {postes.length === 0 && devis.lecture.etat === "en_cours" && <p className="px-[18px] pb-2 text-courant text-encre-2">Les postes lus sur les plans viendront ici, avec vos prix.</p>}
            {postes.map((p, i) => (
              <LignePoste key={p.cle} poste={p} rang={i + 1} verrouille={verrouille} onOuvrir={(prix) => (verrouille ? undefined : modifier(() => setOuvert({ cle: p.cle, prix })))} />
            ))}
            {!verrouille && (
              <div className="flex flex-col gap-2 px-3 pt-2 pb-1">
                <Bouton variante="secondaire" taille="compacte" icone={Plus} className="flex-1" onClick={ajouter}>
                  Ajouter un poste
                </Bouton>
                <BoutonIA dispo={dispoIA} taille="compacte" onClick={() => ouvrirLIA({ sorte: "ajout" })}>
                  Ajouter avec l&apos;IA
                </BoutonIA>
                {/* Demande du patron (25.11.2026) : « rajouter des plans si j'ai oublié d'en mettre dès le début ». La fonction
                    existait, en lien dans une phrase grise : il ne la voyait pas. Un vrai bouton, à côté des deux autres ajouts. */}
                {devis.status === "done" && (
                  <Bouton variante="secondaire" taille="compacte" icone={FileUp} className="flex-1" onClick={() => apresEnregistrement(() => setPanneau("plans"))}>
                    Joindre des plans
                  </Bouton>
                )}
              </div>
            )}
            {/* Maquette, écran 8 : les plans sont une aide, jamais un passage obligé ; leurs postes s'ajoutent à ceux tapés. */}
            {!verrouille && devis.status === "done" && (
              <p className="px-[18px] pt-1 pb-2 text-second text-encre-2">Plans oubliés ? L&apos;IA les lit et ajoute leurs postes, avec vos prix. Les postes déjà là restent.</p>
            )}
          </Carte>
          )}
        </div>
        <div className="empty:hidden max-xl:order-7 xl:contents">
          {/* Écrans 14 et 15 : après les postes, une carte courte ; les questions (une par poste) s'ouvrent en panneau. */}
          {!verrouille && <CarteQuestions nombre={questions.length} plans={devis.fichiers} onOuvrir={() => setPanneau("questions")} />}
        </div>
        <div className="empty:hidden max-xl:order-7 xl:contents">
          {(iaPostes.length > 0 || remarques) && (
            <Repli titre="Ce que l'IA a compris" apercu={devis.fichiers.length > 0 ? `${devis.fichiers.length} plan${devis.fichiers.length > 1 ? "s" : ""}` : undefined}>
              <div className="flex flex-col gap-3 px-[18px] pb-2 text-courant">
                {devis.fichiers.length > 0 && <p className="text-second text-encre-2">Lu sur : {devis.fichiers.join(", ")}. Vérifiez les quantités avant d&apos;envoyer.</p>}
                {!verrouille && (
                  <Bouton variante="secondaire" taille="compacte" icone={FileUp} className="self-start" onClick={() => apresEnregistrement(() => setPanneau("plans"))}>
                    Joindre d&apos;autres plans
                  </Bouton>
                )}
                {remarques && (
                  <div>
                    <p className="flex items-center gap-1.5 font-bold">
                      <Sparkles aria-hidden className="size-4 stroke-2" />
                      Ses remarques
                    </p>
                    <p className="mt-1 text-encre-2">{remarques}</p>
                  </div>
                )}
                {iaPostes.map((p) => {
                  const note = remarqueLisible(p.note);
                  return (
                    <div key={p.cle} className="border-t border-filet pt-3">
                      <p className="line-clamp-2 font-semibold">Poste {postes.indexOf(p) + 1} : {p.designation}</p>
                      {p.source && <p className="mt-0.5 text-second text-encre-2">Quantité : {p.source}.</p>}
                      {note && <p className="mt-0.5 text-second text-encre-2">À vérifier : {note}</p>}
                      {p.cfc && <p className="mt-0.5 text-second text-encre-3">CFC {p.cfc}</p>}
                    </div>
                  );
                })}
              </div>
            </Repli>
          )}
        </div>
        <div className="empty:hidden max-xl:order-11 xl:contents">
          <RepliSuivi devis={devis} />
        </div>
        </div>
        <div className="max-xl:contents xl:sticky xl:top-4 xl:flex xl:flex-col xl:gap-3.5">
          <div className="hidden xl:block">{totalEtAction("carte")}</div>
          {/* Ordinateur large : la demande à l'IA sous le total (maquette, planche ordinateur). */}
          {large && dispoIA.sorte === "prete" && <CarteConsigneColonne c={ia} />}
          {large && dispoIA.sorte === "grisee" && (
            <BoutonIA dispo={dispoIA} onClick={() => undefined} className="rounded-carte bg-carte p-3 shadow-carte">
              Modifier avec l&apos;IA
            </BoutonIA>
          )}
        <div className="empty:hidden max-xl:order-4 xl:contents">
          <CarteChezLeClient
            onRedonnerLien={() => setPanneau("lien")}
            onSignePapier={() => setPanneau("papier")}
            devis={devis}
            envoi={envoi}
            email={client.email.trim() || devis.sentTo || ""}
            telephone={client.telephone}
            // Le rappel d'un mois : gagné et perdu par les panneaux existants (signé sur le papier, abandonner ce devis).
            rappel={<RappelDuDevis devis={devis} onGagne={() => setPanneau("papier")} onPerdu={() => setPanneau("abandon")} />}
          />
        </div>
        <div className="empty:hidden max-xl:order-9 xl:contents">
          <Carte titre="Client">
            <button
              type="button"
              disabled={verrouille}
              onClick={() =>
                modifier(() => {
                  setVersLeChantier(false);
                  setPanneau("client");
                })
              }
              className="flex min-h-16 w-full items-start gap-3.5 px-[18px] py-2.5 text-left enabled:hover:bg-carte-2/60"
            >
              <UserRound aria-hidden className="mt-0.5 size-[22px] shrink-0 stroke-2 text-encre-2" />
              <span className="min-w-0 flex-1">
                <span className="block text-courant font-semibold">{nomLu || "Client à indiquer"}</span>
                <span className="mt-0.5 block text-second text-encre-2 [overflow-wrap:anywhere]">
                  {[client.adresse.replace(/\s*\n\s*/g, ", "), client.email, client.telephone].filter((x) => x.trim()).join(" · ") || "Ni adresse ni e-mail"}
                </span>
                {!client.email.trim() && !verrouille && <span className="mt-0.5 block text-second font-bold text-action-texte">Ajouter son e-mail</span>}
              </span>
              {!verrouille && <span className="shrink-0 self-center text-second font-bold text-action-texte">Changer</span>}
            </button>
            {devis.clientId ? (
              <a href={`/clients/${devis.clientId}`} className="flex min-h-14 items-center gap-3.5 border-t border-filet px-[18px] py-2.5 hover:bg-carte-2/60">
                <Contact aria-hidden className="size-[22px] shrink-0 stroke-2 text-encre-2" />
                <span className="min-w-0 flex-1 text-courant font-semibold">Voir sa fiche du carnet</span>
                <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
              </a>
            ) : (
              client.nom.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    // Une écriture à part : tout doit être enregistré avant, sinon la page relue l'effacerait.
                    apresEnregistrement(() => setPanneau("rattacher"));
                  }}
                  className="flex min-h-14 w-full items-center gap-3.5 border-t border-filet px-[18px] py-2.5 text-left hover:bg-carte-2/60"
                >
                  <Contact aria-hidden className="size-[22px] shrink-0 stroke-2 text-encre-2" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-courant font-semibold">Le rattacher au carnet</span>
                    <span className="block text-second text-encre-2">Pour retrouver ses devis sur sa fiche</span>
                  </span>
                  <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
                </button>
              )
            )}
            {devis.projet ? (
              <a href={`/chantiers/${devis.projet.id}`} className="flex min-h-14 items-center gap-3.5 border-t border-filet px-[18px] py-2.5 hover:bg-carte-2/60">
                <MapPin aria-hidden className="size-[22px] shrink-0 stroke-2 text-encre-2" />
                <span className="min-w-0 flex-1">
                  <span className="block text-courant font-semibold">{devis.projet.titre}</span>
                  <span className="block text-second text-encre-2">Le chantier · ouvrir sa page</span>
                </span>
                <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
              </a>
            ) : (
              // Le chantier tel que le client le lira (chantierEcrit : la règle du PDF, de l'Excel, de sa page et de l'e-mail). Sans
              // chantier indiqué (le titre ne fait que redire le client), il n'en lira pas : on le dit, et on propose d'en indiquer un.
              (() => {
                const ecrit = chantierEcrit(titre, client.nom);
                if (ecrit)
                  return (
                    <p className="flex min-h-14 items-center gap-3.5 border-t border-filet px-[18px] py-2.5 text-courant">
                      <MapPin aria-hidden className="size-[22px] shrink-0 stroke-2 text-encre-2" />
                      {ecrit}
                    </p>
                  );
                return (
                  <button
                    type="button"
                    disabled={verrouille}
                    onClick={() =>
                      modifier(() => {
                        setVersLeChantier(true);
                        setPanneau("client");
                      })
                    }
                    className="flex min-h-14 w-full items-start gap-3.5 border-t border-filet px-[18px] py-2.5 text-left enabled:hover:bg-carte-2/60"
                  >
                    <MapPin aria-hidden className="mt-0.5 size-[22px] shrink-0 stroke-2 text-encre-2" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-courant font-semibold">Pas de chantier indiqué</span>
                      <span className="block text-second text-encre-2">{LE_CLIENT_NE_LIRA_PAS}</span>
                    </span>
                    {!verrouille && <span className="shrink-0 self-center text-second font-bold text-action-texte">Indiquer</span>}
                  </button>
                );
              })()
            )}
            <LieuDesTravaux devis={devis} verrouille={verrouille} />
            <AutresEntreprises devis={devis} />
          </Carte>
        </div>
        <div className="empty:hidden max-xl:order-8 xl:contents">
          <CartePourCeDevis
            devis={devis}
            verrouille={verrouille}
            onOuvrir={(partie) =>
              modifier(() => {
                // Une écriture à part (nouvelle version) : tout doit être enregistré avant, sinon la page relue l'effacerait.
                apresEnregistrement(() => {
                  setPartiePourCeDevis(partie);
                  setPanneau("pour_ce_devis");
                });
              })
            }
          />
        </div>
        {/* La carte « Facture d'acompte » est retirée (relecture de l'ergonome) : un écran ne promet pas ce qui n'existe pas. */}
        </div>
      </div>

      {/* Téléphone et ordinateur moyen : la barre collée en bas ; ordinateur large : la même, en carte dans la colonne de droite. */}
      <BarreActions className={cn(COLONNE, "xl:hidden")} principal={totalEtAction("barre")} />

      {/* Écran 15 : les questions de l'IA. La dernière répondue, le panneau se referme de lui-même (plus rien à y faire). */}
      <Panneau
        ouvert={panneau === "questions" && questions.length > 0 && !verrouille}
        onFermer={() => setPanneau(null)}
        titre="Ce que l'IA a compris"
        intro={`${titreQuestions(questions.length)} : un toucher change la quantité ou l'article du poste. « Je ne sais pas » laisse le poste tel quel.`}
      >
        <VueQuestions questions={questions} enCours={enCours} onChoisir={(cle, choix) => repondre(cle, choix)} onIgnorer={(cle) => repondre(cle, null)} sansCarte />
      </Panneau>
      <PanneauSignePapier ouvert={panneau === "papier"} onFermer={() => setPanneau(null)} devis={devis} totalHT={t.net} apres={apres} />
      <PanneauJoindrePlans ouvert={panneau === "plans"} onFermer={() => setPanneau(null)} devis={devis} version={() => enr.version} executer={executer} apres={apres} />

      {/* Un poste, en panneau. */}
      <PanneauPoste
        ouvert={Boolean(ouvertPoste)}
        poste={ouvertPoste}
        rang={rangOuvert}
        nombre={postes.length}
        companyId={devis.companyId}
        entreprise={devis.entreprise}
        quoteId={devis.id}
        enregistre={enregistreTout}
        version={() => enr.version}
        focaliserPrix={Boolean(ouvert?.prix)}
        onChanger={(patch) => ouvertPoste && changerPoste(ouvertPoste.cle, patch)}
        onMonter={() => ouvertPoste && deplacer(ouvertPoste.cle, -1)}
        onDescendre={() => ouvertPoste && deplacer(ouvertPoste.cle, 1)}
        onRetirer={() => {
          if (!ouvertPoste) return;
          const retire = ouvertPoste;
          setOuvert(null);
          if (retire.origin === null) {
            // Un poste neuf, jamais écrit : il quitte l'écran, rien à défaire chez le serveur ; « Annuler » le remet tel quel.
            const place = postes.indexOf(retire);
            modifier(() => setPostes((liste) => liste.filter((p) => p.cle !== retire.cle)));
            montrer("Poste retiré du devis.", { annuler: () => setPostes((liste) => [...liste.slice(0, place), retire, ...liste.slice(place)]) });
            return;
          }
          retirerUnPoste(retire.cle);
        }}
        onFermer={fermerLePoste}
        onSuivant={() => {
          const i = ouvertPoste ? postes.indexOf(ouvertPoste) : -1;
          if (i >= 0 && i < postes.length - 1) setOuvert({ cle: postes[i + 1].cle, prix: lu(postes[i + 1]).prix === null });
          else ajouter();
        }}
        ia={
          ouvertPoste && ouvertPoste.origin !== null && dispoIA.sorte !== "absente"
            ? {
                dispo: dispoIA,
                onChanger: () => {
                  const p = ouvertPoste;
                  fermerLePoste();
                  setPosteDeLIA(p.cle);
                  ouvrirLIA({ sorte: "poste", cle: p.cle, rang: p.origin!, designation: p.designation });
                },
              }
            : null
        }
        apresBibliotheque={(r) => {
          // Notre propre écriture : sa version et son empreinte, sinon le prochain enregistrement serait refusé en conflit.
          enr.ecritAilleurs(r);
          forcer.current = true;
          setOuvert(null);
          router.refresh();
        }}
      />

      {/* « Modifier avec l'IA » : un seul panneau pour les trois entrées (sur ordinateur large, tout le devis vit dans la colonne). */}
      <PanneauConsigne
        c={ia}
        ouvert={ia.ouvert && !ia.dansLaColonne}
        onRevenirAuPoste={
          ia.entree.sorte === "poste" && posteDeLIA
            ? () => {
                const cle = posteDeLIA;
                ia.fermer();
                if (postes.some((p) => p.cle === cle)) setOuvert({ cle, prix: false });
              }
            : null
        }
      />

      {/* Le client et le chantier. */}
      <Panneau
        ouvert={panneau === "client"}
        onFermer={() => {
          setPanneau(null);
          void enregistrerMaintenant();
        }}
        titre="Client" intro="Ce que le client lira en tête du devis. Tout s'enregistre seul." pied={
          <Bouton
            large
            onClick={() => {
              setPanneau(null);
              void enregistrerMaintenant();
            }}
          >
            C&apos;est bon
          </Bouton>
        }
      >
        <div className="flex flex-col gap-3.5">
          <Champ label="Nom du client" value={client.nom} maxLength={200} onChange={(e) => setClient((c) => ({ ...c, nom: e.target.value }))} placeholder="Nom, régie, architecte…" />
          <ZoneTexte label="Adresse" value={client.adresse} maxLength={500} onChange={(e) => setClient((c) => ({ ...c, adresse: e.target.value }))} placeholder={"Rue et numéro\nNPA et localité"} className="[&_textarea]:min-h-24" />
          <Champ label="E-mail" type="email" inputMode="email" value={client.email} maxLength={320} onChange={(e) => setClient((c) => ({ ...c, email: e.target.value }))} placeholder="Pour lui envoyer le devis" aide={client.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(client.email.trim()) ? "Cet e-mail ne semble pas valable : il ne sera pas enregistré tel quel." : undefined} />
          <Champ label="Téléphone (pour vous, il n'est pas sur le devis)" type="tel" inputMode="tel" value={client.telephone} maxLength={40} onChange={(e) => setClient((c) => ({ ...c, telephone: e.target.value }))} />
          <Champ
            label="Chantier (titre du devis)"
            value={titre}
            maxLength={200}
            onChange={(e) => setTitre(e.target.value)}
            placeholder="Lieu ou nature des travaux"
            // Ouverte par « Pas de chantier indiqué » (vu au navigateur) : le curseur va droit au chantier, et le nom du client
            // qui le remplace en attendant est tout sélectionné : on tape, il s'en va.
            data-autofocus={versLeChantier || undefined}
            onFocus={(e) => {
              if (versLeChantier && !chantierEcrit(titre, client.nom)) e.currentTarget.select();
            }}
            aide={chantierEcrit(titre, client.nom) ? undefined : "Pour l'instant, le nom du client : le client ne lira pas de ligne « Chantier »."}
          />
        </div>
      </Panneau>

      {/* « ⋯ » : ce qui sert moins souvent. */}
      <Panneau ouvert={panneau === "menu"} onFermer={() => setPanneau(null)} titre={`Devis ${devis.numero}`}>
        <div className="flex flex-col gap-1">
          <OptionIA
            dispo={dispoIA}
            onClick={() => {
              setPanneau(null);
              modifierAvecLIA();
            }}
          />
          {devis.status === "done" && <OptionLien icone={Eye} titre="Voir comme le client" detail="Rien n'est envoyé, et votre visite ne compte pas comme une ouverture." href={`/apercu/devis/${devis.id}`} />}
          {devis.status === "done" && (
            <Option icone={FileDown} {...lignePdf(devis)} onClick={() => ouvrirApresEnregistrement(`/api/devis/${devis.id}/pdf`)} />
          )}
          {devis.status === "done" && <Option icone={FileSpreadsheet} titre="Télécharger en Excel" onClick={() => ouvrirApresEnregistrement(`/api/devis/${devis.id}/xlsx`)} />}
          {devis.signe && devis.acceptedAt && (
            <Option icone={FileSignature} titre="Télécharger le PDF signé" detail="Celui que le client a signé en ligne, jamais refait" onClick={() => window.open(`/api/devis/${devis.id}/pdf-signe`, "_blank")} />
          )}
          {!verrouille && <Option icone={FileUp} titre="Joindre des plans" detail="L'IA les lit ; ses postes s'ajoutent à ceux du devis" onClick={() => apresEnregistrement(() => setPanneau("plans"))} />}
          {(etat === "envoye" || etat === "a_relancer") && !envoi.enSuspens && (
            <Option icone={PenLine} titre="Il l'a déjà signé sur le papier" detail="Il passe en « Signés » et ne se modifie plus" onClick={() => setPanneau("papier")} />
          )}
          {devis.sentAt && devis.sentChannel !== "main_propre" && !modifie && (
            <Option icone={Share2} titre="Redonner le lien au client" detail="Le même lien que celui qu'il a reçu : copier, WhatsApp, SMS" onClick={() => setPanneau("lien")} />
          )}
          {devis.status === "done" && <Option icone={Copy} titre="En faire une copie" detail="Un nouveau devis, nouveau numéro : pour corriger un devis signé, ou repartir de celui-ci" disabled={enCours} onClick={() => apresEnregistrement(() => demarrer(() => copier()))} />}
          {(etat === "a_finir" || etat === "envoye" || etat === "a_relancer") && !envoi.enSuspens && (
            <Option icone={Archive} titre="Abandonner ce devis" detail="Il sera classé perdu ; « Annuler » le remet" onClick={() => setPanneau("abandon")} />
          )}
          {/* Un devis signé, en ligne, sur papier ou noté gagné, ne se supprime pas (le serveur le refuse) : on en fait une copie. */}
          {/* Décision du patron (17.11.2026) : un devis parti chez un client ne se supprime plus, il s'abandonne (il reste dans
              Perdus avec sa raison). « Supprimer » seulement pour un devis jamais envoyé, par la règle du serveur (refusSuppression,
              journal des envois compris : page.tsx). */}
          {devis.supprimable && <Option icone={Trash2} titre="Supprimer ce devis" detail="Il disparaît, avec son suivi" className="text-erreur" onClick={() => setPanneau("supprimer")} />}
        </div>
      </Panneau>

      <Panneau ouvert={panneau === "supprimer"} onFermer={() => setPanneau(null)} titre="Supprimer ce devis ?" intro={`Le devis ${devis.numero} et son suivi disparaissent. Ce geste ne se défait pas.`} verrouille={enCours}>
        <div className="flex flex-col gap-2">
          <Bouton
            large
            enCours={enCours}
            className="bg-erreur text-white hover:bg-erreur"
            onClick={() =>
              demarrer(async () => {
                const r = await auReseau(() => deleteQuote(devis.id, null));
                if (r?.error) {
                  // Le serveur refuse quand même (parti entre-temps) : sa phrase, puis l'abandon, qui garde le devis et sa raison.
                  montrer(r.error);
                  if (/abandonnez-le/i.test(r.error)) setPanneau("abandon");
                  return;
                }
                montrer(r?.message ?? "Devis supprimé.", { suivre: true });
                router.push(devis.projet ? `/chantiers/${devis.projet.id}` : "/chantiers?etape=devis");
              })
            }
          >
            Oui, supprimer
          </Bouton>
          <Bouton large variante="secondaire" onClick={() => setPanneau(null)}>
            Le garder
          </Bouton>
        </div>
      </Panneau>

      {/* L'envoi : le prix manquant d'abord, puis la manière. */}
      <PanneauPrixManquant
        ouvert={panneau === "prix"}
        onFermer={() => setPanneau(null)}
        quoteId={devis.id}
        poste={premierSansPrix(postes)}
        version={() => enr.version}
        executer={executer}
        apres={(message) => {
          // Le prix réglé, l'envoi reprend de lui-même quand la page a relu le devis (repriseDeLEnvoi).
          repriseApres.current = enr.version;
          apres(message);
        }}
      />
      <PanneauRedonnerLien ouvert={panneau === "lien"} onFermer={() => setPanneau(null)} devis={devis} total={t.gross} />
      <PanneauRattacher ouvert={panneau === "rattacher"} onFermer={() => setPanneau(null)} quoteId={devis.id} client={client} apres={apres} />
      {/* Monté à chaque ouverture : il part de ce qui est enregistré ; le refermer après une frappe l'enregistre. */}
      {panneau === "pour_ce_devis" && <PanneauPourCeDevis ouvert onFermer={() => setPanneau(null)} devis={devis} postes={postes} version={() => enr.version} executer={executer} apres={apres} partie={partiePourCeDevis} />}
      {email && (
        <PanneauEnvoi
          // Remonté à chaque ouverture : il part de l'e-mail du moment, jamais de celui du chargement de la page.
          key={email.ouverture}
          vueInitiale={email.vue}
          corrige={email.corrige}
          ouvert={panneau === "envoi"}
          onFermer={() => setPanneau(null)}
          devis={devis}
          envoi={envoi}
          client={{ nom: client.nom, email: client.email }}
          total={t.gross}
          version={() => enr.version}
          apres={apres}
          email={email.saisi}
          avisEmail={email.avis}
          onSaisie={(saisi) => {
            if (memoireEmail.current) memoireEmail.current = { ...memoireEmail.current, saisi };
          }}
        />
      )}
      {/* Une seule relance par panneau (sa clé) : une correction en cours n'est jamais remise à zéro par la page relue ;
          le panneau suit la relance du serveur et dit, à l'enregistrement, si elle a changé entre-temps. */}
      {/* La relance a disparu pendant qu'elle était ouverte (signée, perdue, envoyée ou écartée ailleurs) : on dit pourquoi,
          d'après le devis relu, au lieu de fermer sans rien dire. */}
      {!envoi.relance && (
        <Panneau ouvert={panneau === "relance"} onFermer={() => setPanneau(null)} titre="La relance n'a plus lieu d'être">
          <div className="flex flex-col gap-3">
            <p className="text-courant">{phraseRelanceRetiree(etat, retraitRelance)}</p>
            <Bouton large variante="secondaire" onClick={() => setPanneau(null)}>
              Fermer
            </Bouton>
          </div>
        </Panneau>
      )}
      {envoi.relance && (
        <PanneauRelance
          key={envoi.relance.id}
          retour={retourRelance}
          onRetourVu={() => setRetourRelance(false)}
          etatDevis={etat}
          onRetiree={relanceRetiree}
          onReussi={() => {
            oublierLeRetrait(devis.id);
            setRetraitRelance(null);
          }}
          ouvert={panneau === "relance"}
          onFermer={() => setPanneau(null)}
          relance={envoi.relance}
          apres={apres}
        />
      )}
      <Panneau
        ouvert={panneau === "abandon"}
        onFermer={() => setPanneau(null)}
        verrouille={abandon.enCours}
        titre="Abandonner ce devis ?"
        intro="Il sera classé perdu et ne sera plus proposé à l'envoi ni à la relance. Vous le retrouverez dans « Perdus »."
      >
        <div className="flex flex-col gap-2">
          <p className="mx-1 text-second font-semibold text-encre-2">Pourquoi ? (facultatif, pour vous)</p>
          <div className="mb-2 flex flex-wrap gap-2">
            {RAISONS_ABANDON.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={raison === r}
                onClick={() => setRaison((x) => (x === r ? null : r))}
                className={cn("min-h-12 rounded-full px-4 text-courant font-semibold", raison === r ? "bg-encre text-fond" : "shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2")}
              >
                {r}
              </button>
            ))}
          </div>
          <Bouton large enCours={abandon.enCours} className="bg-erreur text-white hover:bg-erreur" onClick={() => abandon.abandonner(raison, () => setPanneau(null))}>
            Abandonner : classer perdu
          </Bouton>
          <Bouton large variante="secondaire" onClick={() => setPanneau(null)}>
            Le garder
          </Bouton>
        </div>
      </Panneau>

      <Panneau ouvert={refusRelance !== null} onFermer={() => setRefusRelance(null)} titre="Relancer le client" intro={refusRelance?.texte}>
        <div className="flex flex-col gap-2">
          {refusRelance && lienTelephone(refusRelance.telephone) ? (
            <BoutonLien href={lienTelephone(refusRelance.telephone)!} icone={Phone} large>
              L&apos;appeler : {refusRelance.telephone}
            </BoutonLien>
          ) : (
            <p className="text-courant text-encre-2">Son numéro n&apos;est pas connu : ajoutez-le dans « Client » pour pouvoir l&apos;appeler d&apos;ici.</p>
          )}
          <Bouton large variante="secondaire" onClick={() => setRefusRelance(null)}>
            Plus tard
          </Bouton>
        </div>
      </Panneau>

      {/* Choix 2 A du patron : un devis chez le client se corrige, en le disant avant. */}
      <Panneau
        ouvert={aFaireApres !== null}
        onFermer={() => setAFaireApres(null)}
        titre={(texteAvertissement ?? devis.avertissement ?? "").startsWith("Ce devis a été remis") ? "Ce devis a été remis au client" : "Ce devis est chez le client"}
        intro={`${(texteAvertissement ?? devis.avertissement ?? "").replace(/^Ce devis est chez le client\. |^Ce devis a été remis au client\. /, "")} Il garde son numéro.`}
      >
        <div className="flex flex-col gap-2">
          <Bouton
            large
            onClick={() => {
              setCorrectionAcceptee(true);
              correctionRef.current = true;
              const geste = aFaireApres;
              setAFaireApres(null);
              geste?.();
            }}
          >
            Corriger, puis le renvoyer
          </Bouton>
          <Bouton large variante="secondaire" onClick={() => setAFaireApres(null)}>
            Ne rien changer
          </Bouton>
        </div>
      </Panneau>
    </div>
  );

  async function copier() {
    const r = await auReseau(() => copierLeDevis(devis.id));
    if (r.error || !r.quoteId) return montrer(r.error ?? "Copie impossible. Réessayez.");
    montrer(r.message ?? "Copie créée.", { suivre: true });
    router.push(`/chantiers/devis/${r.quoteId}`);
  }
}

/** « Enregistré », « Enregistrement… », ou ce qui empêche d'enregistrer, à côté de l'état. */
function IndicateurEnregistrement({ etat, onReessayer, onRecharger }: { etat: EtatEnregistrement; onReessayer: () => void; onRecharger: () => void }) {
  if (etat.sorte === "enregistre")
    return (
      <span className="inline-flex items-center gap-1 text-second text-encre-2">
        <Check aria-hidden className="size-4 stroke-2 text-action-texte" />
        Enregistré
      </span>
    );
  if (etat.sorte === "en_cours")
    return (
      <span className="inline-flex items-center gap-1 text-second text-encre-2" aria-live="polite">
        <LoaderCircle aria-hidden className="size-4 animate-spin stroke-2 motion-reduce:animate-none" />
        Enregistrement…
      </span>
    );
  return (
    // Sur sa propre ligne, le geste en vrai bouton sous le texte : il se trouve d'un coup d'œil et se touche du pouce.
    <span role="alert" className="flex w-full flex-col items-start gap-2 text-second font-semibold text-erreur">
      <span className="flex items-start gap-1.5">
        <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
        <span>{etat.texte}</span>
      </span>
      {/* Un conflit ne se « réessaie » pas (la même version échouerait toujours) : seul « Recharger » en sort. */}
      {etat.sorte === "erreur" && (
        <Bouton variante="secondaire" taille="compacte" onClick={onReessayer}>
          Réessayer
        </Bouton>
      )}
      {etat.sorte === "conflit" && (
        <Bouton variante="secondaire" taille="compacte" onClick={onRecharger}>
          Recharger
        </Bouton>
      )}
    </span>
  );
}

/** Une ligne de poste : rang, désignation (trois lignes), quantité × prix, total ; sans prix, sa case de prix en orangé. */
function LignePoste({ poste, rang, verrouille, onOuvrir }: { poste: Poste; rang: number; verrouille: boolean; onOuvrir: (prix: boolean) => void }) {
  const { prix } = lu(poste);
  const total = totalLigne(poste);
  const manque = prix === null && !poste.option;
  const incomplet = probleme(poste);
  const Racine = verrouille ? "div" : "button";
  return (
    <div data-poste className="relative">
      <Racine
        {...(verrouille ? {} : { type: "button" as const, onClick: () => onOuvrir(false) })}
        className={cn("grid w-full grid-cols-[30px_minmax(0,1fr)_auto] items-start gap-3 px-4 py-3 text-left", !verrouille && "hover:bg-carte-2/60")}
      >
        <span aria-hidden className={cn("mt-0.5 grid size-[30px] place-items-center rounded-full text-[15px] font-bold", manque ? "bg-presse-fond text-presse" : "bg-carte-2")}>
          {rang}
        </span>
        <span className="min-w-0">
          <span className="line-clamp-3 text-courant leading-snug font-semibold">{poste.designation.trim() || "Nouveau poste"}</span>
          <span className="mt-0.5 block text-second text-encre-2">
            {quantiteEnClair(poste) || "Quantité à indiquer"}
            {prix !== null && !Number.isNaN(prix) ? ` à CHF ${formatAmount(prix)}` : ""}
            {manque && <b className="font-semibold text-presse"> · pas de prix</b>}
            {poste.option && " · en option"}
          </span>
          {incomplet && poste.origin === null && <span className="mt-0.5 block text-second font-semibold text-presse">Pas encore enregistré</span>}
        </span>
        {/* Sans prix, la colonne garde la place de la case de prix posée par-dessus : la désignation ne passe jamais dessous. */}
        {manque && !verrouille ? (
          <span aria-hidden className="block w-28" />
        ) : (
          // Une option n'est pas comptée : son montant en gris, entre parenthèses, sous une pastille « option ».
          <span className={cn("text-right text-courant whitespace-nowrap", poste.option ? "font-semibold text-encre-2" : "font-bold")}>
            {poste.option && <span className="mb-0.5 block text-second font-semibold text-encre-2">option</span>}
            {total !== null ? (poste.option ? `(${formatAmount(total)})` : formatAmount(total)) : manque ? "" : "—"}
          </span>
        )}
      </Racine>
      {manque && !verrouille && (
        <button
          type="button"
          onClick={() => onOuvrir(true)}
          className="absolute top-2.5 right-3 flex min-h-12 min-w-28 items-center justify-end rounded-champ border-2 border-presse-point bg-carte px-3 text-courant font-semibold text-encre-3"
        >
          CHF{poste.unite ? ` ${parUnite(poste.unite)}` : ""}
        </button>
      )}
    </div>
  );
}

/** Le bouton de la barre : envoyer (étape 4 : sur cette page), sinon le geste de l'état. */
function ActionPrincipale({
  etat,
  renvoyer,
  verrouille,
  enCours,
  enregistrement,
  relance,
  sansPoste,
  ajouter,
  repondre,
  envoyer,
  relancer,
  remettre,
  copier,
}: {
  etat: EtatDevis;
  /** Corrigé depuis l'envoi : il repart au client, avec le même numéro. */
  renvoyer: boolean;
  verrouille: boolean;
  enCours: boolean;
  enregistrement: boolean;
  relance: boolean;
  /** Aucun poste du devis de base (vide, ou seulement des options) : l'envoi serait refusé, on propose d'ajouter un poste. */
  sansPoste: boolean;
  ajouter: () => void;
  /** Une question du client attend : « Répondre » remplace « Relancer ». */
  repondre: (() => void) | null;
  envoyer: () => void;
  relancer: () => void;
  remettre: (() => void) | null;
  copier: () => void;
}) {
  // Au téléphone (390 px), à côté d'un total à quatre chiffres : sans icône et un peu moins large, le bouton tient dans la
  // barre ; s'il le faut, il passe sur deux lignes plutôt que de déborder.
  if (etat === "signe") {
    return (
      <Bouton variante="secondaire" enCours={enCours} onClick={copier} className="shrink! px-[18px]!">
        En faire une copie
      </Bouton>
    );
  }
  if (etat === "perdu") {
    return remettre ? (
      <Bouton variante="secondaire" enCours={enCours} onClick={remettre} className="shrink! px-[18px]!">
        Le remettre en cours
      </Bouton>
    ) : null;
  }
  if (etat === "a_finir") {
    if (verrouille) return null;
    if (sansPoste)
      return (
        <Bouton icone={Plus} onClick={ajouter} className="px-[18px]">
          Ajouter un poste
        </Bouton>
      );
    return (
      <Bouton enCours={enCours || enregistrement} onClick={envoyer} className="px-[18px]">
        {renvoyer ? "Renvoyer au client" : "Envoyer au client"}
      </Bouton>
    );
  }
  // Une question du client attend : « Répondre », pas « Relancer ».
  if (repondre && (etat === "envoye" || etat === "a_relancer")) {
    return (
      <Bouton icone={MessageCircle} onClick={repondre} className="px-[18px]">
        Répondre
      </Bouton>
    );
  }
  // Envoyé : « Relancer » ouvre la relance préparée, ou la prépare d'abord (rien ne part sans le geste suivant). Un seul mot,
  // comme la maquette (écran 20) : discret tant que la relance n'est pas due, plein quand elle l'est ou qu'elle est prête.
  return (
    <Bouton icone={Repeat} variante={etat === "a_relancer" || relance ? "principal" : "secondaire"} enCours={enCours} onClick={relancer} className="px-[18px]">
      Relancer
    </Bouton>
  );
}
