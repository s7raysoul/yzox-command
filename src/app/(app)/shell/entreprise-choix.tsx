"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useId, useOptimistic, useRef, useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { FormMessage, selectClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { CLE_ONGLETS, LIEN_TOUTES, adresseApresChoix, choixChangeAilleurs, valeurOnglets } from "@/companies/choix";
import type { EntrepriseChoix } from "@/companies/choix-serveur";
import { choisirEntreprise } from "./entreprise-actions";

// « Je travaille pour » : le choix d'entreprise de cet appareil, partagé par les pastilles de la coque (_coque/choix-entreprise),
// Réglages, la palette et les pages filtrées. Même mécanique que la Coque : état optimiste, puis la page redessinée.

const TOUTES = "Toutes les entreprises";
const NOTE = "Sur cet appareil seulement. L'icône de l'application et l'alerte du matin comptent toujours toutes les entreprises.";
const ERREUR_RESEAU = "Choix non enregistré. Réessayez.";

type EntrepriseContexte = {
  /** Actives, par nom. */
  entreprises: EntrepriseChoix[];
  /** null : « Toutes les entreprises ». */
  choix: EntrepriseChoix | null;
  /** Optimiste ; sur /projets, /carte, /suivi seulement, retire ?entreprise= (§ 2.9). */
  choisir(id: string | null): void;
  enCours: boolean;
  /** « Entreprise introuvable. » ou « Choix non enregistré. Réessayez. » ; null sinon. */
  erreur: string | null;
  /** Texte de la zone aria-live du fournisseur (« Vous travaillez pour … »), vide avant un choix et pendant la transition. */
  annonce: string;
};

const Contexte = createContext<EntrepriseContexte | null>(null);

/** Pastille choisie de la rangée visible « Pour quelle entreprise » (en-tête du téléphone ou de l'ordinateur). */
function pastilleDuChoix() {
  return [...document.querySelectorAll<HTMLElement>('[aria-label="Pour quelle entreprise"] [aria-pressed="true"]')].find((b) => b.getClientRects().length > 0);
}

/** Clé qui prévient les autres onglets ; le stockage peut manquer (navigation privée, réglage bloqué) : rien ne casse. */
function lireOnglets() {
  try {
    return localStorage.getItem(CLE_ONGLETS);
  } catch {
    return null;
  }
}

/** Après un choix réussi : les autres onglets ouverts se relisent (voir EntrepriseProvider). */
function prevenirOnglets(id: string | null) {
  try {
    localStorage.setItem(CLE_ONGLETS, valeurOnglets(id));
  } catch {}
}

/** Fournisseur du choix, rendu par (app)/layout.tsx dans la Coque, autour de PaletteProvider. perime : getCookiePerime(). */
export function EntrepriseProvider({
  entreprises,
  choix,
  perime,
  children,
}: {
  entreprises: EntrepriseChoix[];
  choix: string | null;
  perime: boolean;
  children: React.ReactNode;
}) {
  const [affiche, poserOptimiste] = useOptimistic<string | null>(choix);
  const [enCours, startTransition] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  // L'annonce attend la fin de la transition : elle dit le choix du serveur, une fois la page redessinée.
  const [annoncer, setAnnoncer] = useState(false);
  const router = useRouter();
  const efface = useRef(false);
  // Élément qui avait le focus au geste : s'il disparaît avec l'ancien choix, le focus ne tombe pas sur <body>.
  const focusAvant = useRef<Element | null>(null);

  useEffect(() => {
    // Cookie périmé (entreprise désactivée ou supprimée) : effacé une fois, sans annonce ; la page montre déjà toutes les entreprises.
    if (!perime || efface.current) return;
    efface.current = true;
    choisirEntreprise(null)
      .then(({ error }) => {
        if (!error) prevenirOnglets(null);
      })
      .catch(() => {});
  }, [perime]);

  useEffect(() => {
    // Un autre onglet a changé le choix : la coque et la page se relisent avec le cookie, seule source de vérité (la clé ne fait
    // que prévenir). Au retour au premier plan aussi, pour un onglet gelé qui aurait manqué l'événement.
    let relue: string | null = null;
    function relire(valeur: string | null) {
      if (!choixChangeAilleurs(valeur, choix)) return;
      relue = valeur;
      router.refresh();
    }
    function onStorage(event: StorageEvent) {
      if (event.key === CLE_ONGLETS) relire(event.newValue);
    }
    function onVisible() {
      if (document.visibilityState !== "visible") return;
      // Une clé déjà relue sans effet (cookie effacé autrement) ne relance pas un rendu à chaque retour.
      const valeur = lireOnglets();
      if (valeur !== relue) relire(valeur);
    }
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [choix, router]);

  useEffect(() => {
    // Fin de la transition : le bouton du geste a disparu avec l'ancien choix (« × », rangée « Ailleurs », avis de lien…) et le
    // focus est tombé sur <body>. Il va au titre de la page, sinon à la pastille choisie de l'en-tête.
    if (enCours) return;
    const avant = focusAvant.current;
    focusAvant.current = null;
    if (!avant || avant.isConnected) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    const titre = document.querySelector<HTMLElement>("#contenu h1");
    if (titre) {
      if (!titre.hasAttribute("tabindex")) titre.tabIndex = -1;
      titre.focus();
    } else pastilleDuChoix()?.focus();
  }, [enCours]);

  function choisir(id: string | null) {
    // Sur une liste ouverte par un lien d'entreprise (et, sur la Carte, « possibles »), l'adresse change aussi : voir
    // adresseApresChoix. Ailleurs (/entreprises/feuille?entreprise=…), ?entreprise= est l'objet de la page et reste.
    const adresse = adresseApresChoix(window.location, id !== affiche);
    if (id === affiche && !adresse) return;
    setErreur(null);
    setAnnoncer(true);
    focusAvant.current = document.activeElement;
    startTransition(async () => {
      poserOptimiste(id);
      try {
        if (id !== affiche) {
          const { error } = await choisirEntreprise(id);
          if (error) {
            setErreur(error);
            setAnnoncer(false);
            return;
          }
          prevenirOnglets(id);
        }
        if (adresse) router.replace(adresse, { scroll: false });
      } catch (e) {
        // Le choix d'avant revient à la fin de la transition ; l'avis en tête de page et sous le choix dit pourquoi.
        setErreur(ERREUR_RESEAU);
        setAnnoncer(false);
        // Session expirée : le proxy renvoie l'action vers /login ; pas hors réseau (TypeError), comme la Coque.
        if (!(e instanceof TypeError)) router.refresh();
      }
    });
  }

  const choisie = entreprises.find((c) => c.id === affiche) ?? null;
  const confirmee = entreprises.find((c) => c.id === choix) ?? null;
  const annonce = annoncer && !enCours ? `Vous travaillez pour ${confirmee ? confirmee.short : "toutes les entreprises"}.` : "";
  const valeur: EntrepriseContexte = { entreprises, choix: choisie, choisir, enCours, erreur, annonce };

  return (
    <Contexte value={valeur}>
      {/* « contents » : aucune boîte ; le <main> de la mise en page pâlit tant que la page redessinée n'est pas arrivée. */}
      <div className="contents" data-entreprise-en-cours={enCours ? "" : undefined}>
        {children}
        <p aria-live="polite" className="sr-only">
          {annonce}
        </p>
      </div>
    </Contexte>
  );
}

/** Choix affiché (optimiste) et son geste. */
export function useEntreprise(): EntrepriseContexte {
  const contexte = useContext(Contexte);
  if (!contexte) throw new Error("useEntreprise() doit être appelé sous <EntrepriseProvider>.");
  return contexte;
}

/** Avis d'erreur du choix, en tête de <main> (rendu par la mise en page) : seulement quand erreur est posée. */
export function EntrepriseErreur() {
  const { erreur } = useEntreprise();
  if (!erreur) return null;
  return (
    <div role="alert" className="mb-4 lg:mb-6">
      <Notice tone="danger">{erreur}</Notice>
    </div>
  );
}

/**
 * Choix compact (étiquette « Je travaille pour » et select), pour la feuille « Plus » et le panneau de Paramètres. feuille :
 * dans une feuille modale, où la zone aria-live du fournisseur est inerte ; la liste dit alors elle-même le choix fait ici.
 */
export function EntrepriseChoixListe({ feuille = false }: { feuille?: boolean }) {
  const { entreprises, choix, choisir, erreur, annonce } = useEntreprise();
  const id = useId();
  // Seul un choix fait dans cette liste s'y annonce (la feuille la remonte à chaque ouverture : rien d'ancien n'y est relu).
  const [ici, setIci] = useState(false);
  if (entreprises.length < 2) return null;

  return (
    <div className="max-w-xl">
      <h3 id={`${id}-titre`} className="px-3 pb-1 font-sans text-small font-medium text-muted">
        Je travaille pour
      </h3>
      <select
        aria-labelledby={`${id}-titre`}
        aria-describedby={`${id}-note`}
        value={choix?.id ?? ""}
        onChange={(event) => {
          setIci(true);
          choisir(event.target.value || null);
        }}
        className={selectClass}
      >
        <option value="">{TOUTES}</option>
        {entreprises.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <p id={`${id}-note`} className="mt-2 px-3 text-small text-muted">
        {NOTE}
      </p>
      {erreur && <FormMessage className="mt-2">{erreur}</FormMessage>}
      {feuille && (
        <p role="status" className="sr-only">
          {ici ? annonce : ""}
        </p>
      )}
    </div>
  );
}

/** Bouton d'un appui vers « Toutes les entreprises » (variante ghost, petite) ; children par défaut « Toutes les entreprises ». */
export function LienToutes({ className, children }: { className?: string; children?: React.ReactNode }) {
  const { choisir } = useEntreprise();
  return (
    <Button size="sm" variant="ghost" onClick={() => choisir(null)} className={className}>
      {children ?? TOUTES}
    </Button>
  );
}

/**
 * Avis d'une liste qui suit son adresse (?entreprise=) et non le choix de l'appareil (§ 2.9). lien : l'entreprise du lien
 * ("toutes" ou son identifiant) ; sansLien : l'adresse de la page sans le paramètre entreprise.
 */
export function EntrepriseLien({ lien, sansLien, className }: { lien: "toutes" | string; sansLien: string; className?: string }) {
  const { entreprises, choix, choisir } = useEntreprise();
  if (entreprises.length < 2) return null;
  const duLien = lien === LIEN_TOUTES ? null : entreprises.find((c) => c.id === lien.toLowerCase());
  // Lien d'une entreprise qui n'est plus active, ou qui dit la même chose que l'appareil : rien à signaler.
  if (duLien === undefined || (duLien?.id ?? null) === (choix?.id ?? null)) return null;

  const montre = duLien ? duLien.short : "toutes les entreprises";
  const appareil = choix ? choix.short : "toutes les entreprises";
  return (
    <div className={cn("space-y-2", className)}>
      <Notice>
        Ce lien montre {montre}. Vous travaillez pour {appareil}.
      </Notice>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => choisir(duLien?.id ?? null)}>
          Travailler pour {montre}
        </Button>
        <ButtonLink size="sm" variant="ghost" href={sansLien}>
          Revenir à {appareil}
        </ButtonLink>
      </div>
    </div>
  );
}
