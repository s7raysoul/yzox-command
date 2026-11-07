"use client";

import { Check, ChevronsUpDown, ListFilter, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useId, useOptimistic, useRef, useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/dialog";
import { FormMessage, selectClass } from "@/components/ui/field";
import { Menu } from "@/components/ui/menu";
import { Notice } from "@/components/ui/notice";
import { Sceau } from "@/components/ui/sceau";
import { CLE_ONGLETS, LIEN_TOUTES, adresseApresChoix, choixChangeAilleurs, valeurOnglets } from "@/companies/choix";
import type { EntrepriseChoix } from "@/companies/choix-serveur";
import { choisirEntreprise } from "./entreprise-actions";

// « Je travaille pour » : le choix d'entreprise de cet appareil, partagé par la barre du haut, la feuille « Plus »,
// Paramètres, la palette et les pages filtrées. Même mécanique que la Coque : état optimiste, puis la page redessinée.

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

/** Nom lu et info-bulle du bouton de la barre du haut : le choix en entier, puis le geste. */
function nomDuChoix(choix: EntrepriseChoix | null) {
  return choix ? choix.name : "toutes les entreprises";
}

/** Bouton du choix de la barre du haut qui est affiché (sélecteur de l'ordinateur ou carré du téléphone) : leurs noms lus
 *  commencent tous deux par « Je travaille pour : ». */
function boutonDuChoix() {
  return [...document.querySelectorAll<HTMLElement>('header button[aria-label^="Je travaille pour"]')].find((b) => b.getClientRects().length > 0);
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
    // focus est tombé sur <body>. Il va au titre de la page, sinon au bouton du choix de la barre du haut.
    if (enCours) return;
    const avant = focusAvant.current;
    focusAvant.current = null;
    if (!avant || avant.isConnected) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    const titre = document.querySelector<HTMLElement>("#contenu h1");
    if (titre) {
      if (!titre.hasAttribute("tabindex")) titre.tabIndex = -1;
      titre.focus();
    } else boutonDuChoix()?.focus();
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

/** Carré de 28 px de « Toutes les entreprises », à la place d'un sceau. */
function ToutesCarre() {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-[8px] border border-line-strong bg-surface text-fg-2" aria-hidden>
      <ListFilter className="size-4" />
    </span>
  );
}

// Lignes de 56 px de la feuille (vrais boutons radio masqués, anneau de focus sur la ligne, comme AffichageChoix).
const ligneClass = cn(
  "flex min-h-14 cursor-pointer items-center gap-3 rounded-control border border-transparent px-3 py-1 transition-colors hover:bg-surface-2",
  "peer-checked:border-accent peer-checked:bg-accent-soft",
  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
);

/**
 * Feuille « Je travaille pour » : « Toutes les entreprises » puis chaque entreprise active. Un appui choisit et ferme ; les
 * flèches ne font que déplacer le focus (sinon chaque flèche redessinerait la page), Espace et Entrée choisissent.
 */
function ChoixFeuille({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { entreprises, choix, choisir, erreur } = useEntreprise();
  const id = useId();
  const fleche = useRef(false);
  const lignes = [{ id: null, nom: TOUTES, entreprise: null }, ...entreprises.map((c) => ({ id: c.id, nom: c.name, entreprise: c }))];

  function prendre(valeur: string | null) {
    choisir(valeur);
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title="Je travaille pour">
      <div className="min-h-0 overflow-y-auto px-4 pt-3 pb-4">
        <div
          role="radiogroup"
          aria-label="Je travaille pour"
          aria-describedby={`${id}-note`}
          className="space-y-1"
          onPointerDown={() => {
            fleche.current = false;
          }}
          onKeyDown={(event) => {
            fleche.current = /^(Arrow|Home$|End$)/.test(event.key);
            if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
              event.preventDefault();
              prendre(event.target.value || null);
            }
          }}
        >
          {lignes.map((ligne) => (
            <label key={ligne.id ?? "toutes"} className="relative block min-w-0">
              <input
                type="radio"
                name={`${id}-entreprise`}
                value={ligne.id ?? ""}
                checked={(choix?.id ?? null) === ligne.id}
                // Le choix se fait au clic (souris, doigt, Espace) ; une flèche le déclenche aussi, sans choisir.
                onChange={() => {}}
                onClick={() => {
                  if (fleche.current) fleche.current = false;
                  else prendre(ligne.id);
                }}
                className="peer sr-only"
              />
              <span className={ligneClass}>
                {ligne.entreprise ? <Sceau letters={ligne.entreprise.letters} material={ligne.entreprise.material} size={28} /> : <ToutesCarre />}
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium text-fg">{ligne.nom}</span>
                  {ligne.entreprise && (
                    <span className="block text-small text-muted">
                      {ligne.entreprise.cfcCodes.length > 0 ? `CFC ${ligne.entreprise.cfcCodes.join(", ")}` : "Aucun code CFC"}
                    </span>
                  )}
                </span>
                {(choix?.id ?? null) === ligne.id && <Check className="size-5 shrink-0 text-accent" aria-hidden />}
              </span>
            </label>
          ))}
        </div>
        <p id={`${id}-note`} className="mt-3 px-3 text-small text-muted">
          {NOTE}
        </p>
        {erreur && <FormMessage className="mt-2">{erreur}</FormMessage>}
      </div>
    </Sheet>
  );
}

/** Bouton carré de 44 px de la barre du haut (téléphone) ; ouvre la feuille « Je travaille pour ». */
export function EntrepriseBouton() {
  const { entreprises, choix } = useEntreprise();
  const [ouvert, setOuvert] = useState(false);
  if (entreprises.length < 2) return null;
  const nom = nomDuChoix(choix);

  return (
    <>
      {/* Carré, jamais rond : l'avatar du compte, rond, est juste à côté, et le sceau est toujours carré. Actif = encre. */}
      <button
        type="button"
        onClick={() => setOuvert(true)}
        aria-haspopup="dialog"
        aria-label={`Je travaille pour : ${nom}. Changer`}
        title={`Je travaille pour ${nom}`}
        className={cn(
          "grid size-(--control-h) shrink-0 place-items-center rounded-control transition-colors",
          choix ? "bg-surface-2 shadow-[inset_0_0_0_2px_var(--ink)]" : "text-fg-2 hover:bg-surface-2",
        )}
      >
        {choix ? <Sceau letters={choix.letters} material={choix.material} size={24} /> : <ListFilter className="size-5" aria-hidden />}
      </button>
      <ChoixFeuille open={ouvert} onClose={() => setOuvert(false)} />
    </>
  );
}

// Éléments du menu de l'ordinateur : dessin compact de la feuille, 36 px à la souris, 44 px au doigt.
const menuRadioClass =
  "flex h-(--control-h) w-full items-center gap-3 rounded-[10px] px-3 text-left whitespace-nowrap text-[15px] text-fg-2 hover:bg-surface-2 hover:text-fg focus-visible:bg-accent-soft focus-visible:text-fg focus-visible:outline-offset-[-2px] aria-checked:font-medium aria-checked:text-fg pointer-fine:h-9";

/** Sélecteur de la barre du haut de l'ordinateur : bouton à menu, « × » quand une entreprise est choisie. */
export function EntrepriseSelecteur() {
  const { entreprises, choix, choisir } = useEntreprise();
  if (entreprises.length < 2) return null;
  const lignes = [{ id: null, nom: TOUTES, entreprise: null }, ...entreprises.map((c) => ({ id: c.id, nom: c.name, entreprise: c }))];

  return (
    <>
      <Menu
        label={`Je travaille pour : ${nomDuChoix(choix)}. Changer`}
        placement="bottom-end"
        className="min-w-0"
        triggerClassName={cn(
          "flex h-(--control-h) w-full max-w-[360px] min-w-0 items-center gap-2 rounded-control border-[length:var(--trait-champ)] bg-surface px-3 text-[15px] text-fg transition-colors hover:bg-surface-2",
          choix ? "border-transparent shadow-[inset_0_0_0_2px_var(--ink)]" : "border-line-strong hover:border-faint",
        )}
        trigger={
          <>
            {choix ? <Sceau letters={choix.letters} material={choix.material} size={20} /> : <ListFilter className="size-4 shrink-0 text-fg-2" aria-hidden />}
            <span className="shrink-0 text-muted max-xl:sr-only">Je travaille pour{" "}:</span>
            <span className="min-w-0 truncate font-medium">{choix ? choix.short : TOUTES}</span>
            <ChevronsUpDown className="size-4 shrink-0 text-faint" aria-hidden />
          </>
        }
        header={<p className="px-3 pt-2 pb-1.5 text-small font-medium text-muted">Je travaille pour</p>}
      >
        {lignes.map((ligne) => {
          const coche = (choix?.id ?? null) === ligne.id;
          return (
            <button
              key={ligne.id ?? "toutes"}
              type="button"
              role="menuitemradio"
              aria-checked={coche}
              onClick={() => choisir(ligne.id)}
              className={menuRadioClass}
            >
              {ligne.entreprise ? (
                <Sceau letters={ligne.entreprise.letters} material={ligne.entreprise.material} size={20} />
              ) : (
                <ListFilter className="size-4 shrink-0 text-muted" aria-hidden />
              )}
              <span className="min-w-0 flex-1">{ligne.nom}</span>
              <Check className={cn("size-4 shrink-0 text-accent", !coche && "invisible")} aria-hidden />
            </button>
          );
        })}
      </Menu>
      {choix && (
        <button
          type="button"
          onClick={() => choisir(null)}
          aria-label="Revenir à toutes les entreprises"
          title="Revenir à toutes les entreprises"
          className="grid size-(--control-h) shrink-0 place-items-center rounded-control text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg"
        >
          <X className="size-5" aria-hidden />
        </button>
      )}
    </>
  );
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
