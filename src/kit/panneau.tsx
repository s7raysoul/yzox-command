"use client";

import { Check, ChevronDown, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "./cn";
import { insecables } from "./insecables";
import { useEmplacementMessage } from "./message";

// Panneau v4 : au téléphone, il monte du bas (coins de 28 px, poignée) et laisse voir la page dessous ; sur ordinateur, il
// s'ouvre au milieu de l'écran. Fenêtre native (<dialog> + showModal) : le reste de la page devient inerte, Échap ferme, un
// appui sur le voile ferme. Un panneau pose une seule question ; ses choix sont des Option ou des Bouton larges.
// Clavier ouvert au téléphone : le panneau se pose au-dessus et tient dans la partie visible ; le pied (les boutons) n'est
// plus fixé en bas : il suit le contenu, qui garde ainsi la place pour écrire, et une pastille « Les boutons sont plus bas »
// le rappelle et y mène. Clavier fermé, quel que soit le téléphone, le pied reste fixé en bas.

/**
 * Écart (px) entre la hauteur de la fenêtre et la partie visible au-delà duquel on tient le clavier pour ouvert. Un clavier
 * de téléphone en prend 250 et plus ; les barres du navigateur qui se replient, moins de 100.
 */
export const ECART_CLAVIER = 150;

/** Un champ où l'on écrit (le seul cas où un téléphone ouvre son clavier). */
export function ouvreLeClavier(el: Element | null): boolean {
  if (!el || typeof HTMLElement === "undefined" || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el.tagName === "TEXTAREA") return true;
  if (el.tagName !== "INPUT") return false;
  return !["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"].includes((el as HTMLInputElement).type);
}

/**
 * Clavier ouvert : un champ du panneau a le focus et la partie visible a perdu plus d'ECART_CLAVIER par rapport à la
 * fenêtre (la plus grande hauteur vue à cette largeur : certains Android rapetissent aussi la fenêtre). Jamais sur la seule
 * hauteur de l'écran (relecture : un iPhone SE clavier fermé n'a que 548 à 553 px visibles), jamais pendant un zoom au doigt.
 */
export function clavierOuvert(m: { hauteurFenetre: number; hauteurVisible: number; champActif: boolean; zoome: boolean }): boolean {
  return !m.zoome && m.champActif && m.hauteurFenetre - m.hauteurVisible > ECART_CLAVIER;
}

export function Panneau({
  ouvert,
  onFermer,
  titre,
  intro,
  verrouille = false,
  pied,
  accueille,
  className,
  children,
}: {
  /**
   * Règle 6 du message : le nom que demande le message du geste dont ce panneau découle (« Changer », la carte au « Garder ») ;
   * ce message se pose alors en tête, son « Annuler » touchable. Sans nom (par défaut), aucun message n'y entre.
   */
  accueille?: string;
  ouvert: boolean;
  onFermer: () => void;
  titre: string;
  /** Phrase sous le titre. */
  intro?: React.ReactNode;
  /** Action en cours : ni Échap, ni le voile, ni la croix ne ferment. */
  verrouille?: boolean;
  /** Bas du panneau, toujours visible (le bouton qui confirme une longue liste) : il ne défile pas avec le contenu. */
  pied?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titreId = useId();
  const introId = useId();
  const onFermerRef = useRef(onFermer);
  // Fermeture demandée par le parent (ouvert passe à false) : l'événement close qui suit ne rappelle pas onFermer.
  const fermeParParent = useRef(false);
  // L'appui a-t-il commencé sur le voile ? Une sélection commencée dans un champ et relâchée sur le voile ne ferme pas.
  const appuiSurVoile = useRef(false);

  // Clavier ouvert au téléphone : le pied défile avec le contenu ; piedEnVue retire la pastille quand on l'a atteint.
  const [court, setCourt] = useState(false);
  // Le contenu a-t-il défilé ? Le titre prend alors un filet (le texte ne semble plus passer dessous).
  const [contenuDefile, setContenuDefile] = useState(false);
  // Fermé : le filet part avec lui (il ne doit pas réapparaître à la réouverture, contenu revenu en haut).
  const [ouvertAvant, setOuvertAvant] = useState(ouvert);
  if (ouvert !== ouvertAvant) {
    setOuvertAvant(ouvert);
    if (!ouvert) setContenuDefile(false);
  }
  const [piedEnVue, setPiedEnVue] = useState(true);
  const defile = useRef<HTMLDivElement>(null);
  const piedRef = useRef<HTMLDivElement>(null);
  // Règle 6 du message : un message avec « Annuler » se pose ici, en tête, tant que le panneau est ouvert.
  const emplacement = useRef<HTMLDivElement>(null);
  useEmplacementMessage(ouvert, emplacement, accueille);

  useEffect(() => {
    onFermerRef.current = onFermer;
  }, [onFermer]);

  // Clavier ouvert : la page garde sa hauteur (dvh ne rapetisse pas toujours, jamais sur iPhone), seule la partie visible
  // (visualViewport) rapetisse. Le panneau se pose au-dessus du clavier et tient dans ce qui reste. Avec un zoom au doigt,
  // rien ne bouge.
  useEffect(() => {
    const dialog = ref.current;
    const vv = window.visualViewport;
    if (!ouvert || !dialog || !vv) return;
    const visible = vv;
    // La plus grande hauteur de fenêtre vue à cette largeur (une rotation repart de zéro).
    let repere = { largeur: visible.width, hauteur: Math.max(window.innerHeight, visible.height) };
    function suivre() {
      const zoome = visible.scale > 1.01;
      if (Math.abs(visible.width - repere.largeur) > 1) repere = { largeur: visible.width, hauteur: Math.max(window.innerHeight, visible.height) };
      else repere.hauteur = Math.max(repere.hauteur, window.innerHeight);
      const bas = zoome ? 0 : Math.max(0, Math.round(window.innerHeight - visible.height - visible.offsetTop));
      dialog!.style.setProperty("--panneau-bas", `${bas}px`);
      if (zoome) dialog!.style.removeProperty("--panneau-visible");
      else dialog!.style.setProperty("--panneau-visible", `${Math.round(visible.height)}px`);
      const actif = document.activeElement;
      setCourt(clavierOuvert({ hauteurFenetre: repere.hauteur, hauteurVisible: visible.height, champActif: dialog!.contains(actif) && ouvreLeClavier(actif), zoome }));
    }
    // Pendant focusout, le focus n'a pas encore changé de place : on relit à l'image suivante.
    const apres = () => requestAnimationFrame(suivre);
    suivre();
    visible.addEventListener("resize", suivre);
    visible.addEventListener("scroll", suivre);
    dialog.addEventListener("focusin", suivre);
    dialog.addEventListener("focusout", apres);
    return () => {
      visible.removeEventListener("resize", suivre);
      visible.removeEventListener("scroll", suivre);
      dialog.removeEventListener("focusin", suivre);
      dialog.removeEventListener("focusout", apres);
      dialog.style.removeProperty("--panneau-bas");
      dialog.style.removeProperty("--panneau-visible");
      setCourt(false);
    };
  }, [ouvert]);

  const piedQuiDefile = court && Boolean(pied);

  // Le pied qui défile est-il en vue ? Sinon, la pastille « Les boutons sont plus bas » le rappelle.
  useEffect(() => {
    const racine = defile.current;
    const cible = piedRef.current;
    if (!piedQuiDefile || !racine || !cible) return;
    const obs = new IntersectionObserver(([e]) => setPiedEnVue(e.isIntersecting), { root: racine, threshold: 0.5 });
    obs.observe(cible);
    return () => {
      obs.disconnect();
      setPiedEnVue(true);
    };
  }, [piedQuiDefile]);

  // Le panneau vient de changer de forme sous le doigt (clavier ouvert) : le champ où l'on écrit reste en vue.
  useEffect(() => {
    const actif = document.activeElement;
    if (court && actif instanceof HTMLElement && ref.current?.contains(actif)) actif.scrollIntoView({ block: "nearest" });
  }, [court]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (ouvert && !dialog.open) {
      dialog.showModal();
      // Le focus va sur ce que le panneau désigne (data-autofocus : un champ à remplir), sinon sur « Fermer » : jamais sur un
      // choix qui décide (une touche Entrée tenue ne doit rien décider).
      (dialog.querySelector<HTMLElement>("[data-autofocus]") ?? dialog.querySelector<HTMLElement>("[data-fermer]"))?.focus();
    }
    if (!ouvert && dialog.open) {
      fermeParParent.current = true;
      dialog.close();
    }
  }, [ouvert]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titreId}
      aria-describedby={intro ? introId : undefined}
      data-panneau
      // Un panneau ouvert par-dessus un autre (la recherche du matériel sur le panneau d'un poste) est son enfant dans l'arbre de
      // React, qui y fait remonter « close » et « cancel » : seuls ceux de ce panneau-ci comptent.
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        if (verrouille) event.preventDefault();
      }}
      onClose={(event) => {
        if (event.target !== event.currentTarget) return;
        if (fermeParParent.current) {
          fermeParParent.current = false;
          return;
        }
        if (verrouille && ouvert) return event.currentTarget.showModal();
        onFermerRef.current();
      }}
      onPointerDown={(event) => {
        appuiSurVoile.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        const surVoile = event.target === event.currentTarget && appuiSurVoile.current;
        appuiSurVoile.current = false;
        if (surVoile && !verrouille) event.currentTarget.close();
      }}
      className={cn(
        "overflow-hidden bg-panneau p-0 text-encre shadow-flottante backdrop:bg-(--voile)",
        // Téléphone : collé en bas (au-dessus du clavier s'il est ouvert), toute la largeur, 88 % de la hauteur au plus, et
        // jamais plus haut que la partie visible.
        "mx-auto mt-auto mb-(--panneau-bas,0px) max-h-[min(88dvh,calc(var(--panneau-visible,100dvh)-0.75rem))] w-full max-w-none rounded-t-panneau",
        // Ordinateur : au milieu.
        "lg:my-auto lg:max-h-[80dvh] lg:w-[calc(100%-48px)] lg:max-w-[520px] lg:rounded-panneau",
        className,
      )}
    >
      {/* Clavier ouvert : tout le panneau défile d'un bloc, le pied après le contenu ; sinon seul le contenu défile. */}
      <div ref={defile} data-court={piedQuiDefile ? "" : undefined} className={cn("flex max-h-[inherit] flex-col", piedQuiDefile && "overflow-y-auto overscroll-contain")}>
        {/* Règle 6 du message : la place où se pose le message du geste dont ce panneau découle (accueille), tant qu'il est
            ouvert ; aucune place sans nom. Zone polie, mise en silence si le message a déjà été lu. Avant « Fermer » : Maj+Tab y
            mène. */}
        {accueille && <div ref={emplacement} role="status" aria-live="polite" data-emplacement-message className="shrink-0 px-3 pt-3 empty:p-0 lg:px-4 lg:pt-4" />}
        {/* Quand le contenu a défilé, un filet sous le titre : le texte qui remonte ne semble plus passer sous le titre. */}
        <div
          className={cn(
            "relative z-10 shrink-0 pt-2.5 pr-[max(1.25rem,env(safe-area-inset-right))] pl-[max(1.25rem,env(safe-area-inset-left))] transition-shadow lg:px-5 lg:pt-6",
            contenuDefile && "shadow-[0_1px_0_var(--filet)]",
          )}
        >
          <span aria-hidden className="mx-auto mb-3.5 block h-[5px] w-10 rounded-full bg-filet lg:hidden" />
          <button
            type="button"
            onClick={() => ref.current?.close()}
            data-fermer
            disabled={verrouille}
            aria-label="Fermer"
            title="Fermer"
            className="absolute top-2 right-[max(0.75rem,env(safe-area-inset-right))] grid size-12 place-items-center rounded-full text-encre-2 hover:bg-carte-2 hover:text-encre disabled:opacity-45 lg:top-4"
          >
            <X aria-hidden className="size-[22px] stroke-2" />
          </button>
          {/* La ponctuation haute reste collée au mot d'avant : jamais « : pourquoi ? » seul en début de ligne. */}
          <h2 id={titreId} className="mr-12 ml-1 text-titre-panneau font-bold">
            {insecables(titre)}
          </h2>
          {intro && (
            <p id={introId} className="mx-1 mt-1.5 text-courant text-encre-2">
              {typeof intro === "string" ? insecables(intro) : intro}
            </p>
          )}
        </div>
        <div
          onScroll={(e) => setContenuDefile(e.currentTarget.scrollTop > 2)}
          className={cn(
            piedQuiDefile ? "shrink-0" : "min-h-0 overflow-y-auto",
            "pt-4 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] lg:px-5",
            pied ? "pb-3" : "pb-[calc(1.5rem+env(safe-area-inset-bottom))] lg:pb-6",
          )}
        >
          {children}
        </div>
        {piedQuiDefile && !piedEnVue && (
          // Collée au bas de la partie visible, sans prendre de place : elle dit qu'il y a une suite, et un appui y mène.
          <div className="pointer-events-none sticky bottom-0 z-10 h-0">
            <button
              type="button"
              // Le champ garde le focus (le clavier reste ouvert) : on voit les boutons au-dessus du clavier.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => piedRef.current?.scrollIntoView({ block: "end" })}
              className="pointer-events-auto absolute right-4 bottom-3 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-encre px-4 text-second font-bold text-fond shadow-flottante"
            >
              Les boutons sont plus bas
              <ChevronDown aria-hidden className="size-5 stroke-2" />
            </button>
          </div>
        )}
        {pied && (
          <div ref={piedRef} className="shrink-0 border-t border-filet bg-panneau pt-3 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(1rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] lg:px-5 lg:pb-5">
            {pied}
          </div>
        )}
      </div>
    </dialog>
  );
}

const OPTION =
  "flex min-h-15 w-full items-center gap-3.5 rounded-champ px-1.5 py-2 text-left text-[17px] font-semibold text-encre transition-colors hover:bg-carte-2 disabled:cursor-not-allowed disabled:opacity-45";

type OptionCommun = {
  /** Rond gris à icône devant le choix ; sans icône, le choix seul (une liste de raisons). */
  icone?: LucideIcon;
  titre: string;
  /** Ce qui se passe ensuite, en une ligne grise. */
  detail?: string;
};

function OptionContenu({ icone: Icone, titre, detail }: OptionCommun) {
  return (
    <>
      {Icone && (
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-carte-2">
          <Icone className="size-5 stroke-2" />
        </span>
      )}
      <span className="min-w-0">
        {titre}
        {detail && <span className="mt-0.5 block text-second font-medium text-encre-2">{detail}</span>}
      </span>
    </>
  );
}

/**
 * Un choix sans icône (une liste de raisons) a son cadre : sans lui, les raisons se lisaient comme du texte, pas comme des
 * boutons (ergonome, lot 6).
 */
const OPTION_SANS_ICONE = "min-h-14 border border-filet bg-carte px-4";

/** Un choix d'un panneau : rond gris à icône, choix en gras, conséquence dessous. */
export function Option({ icone, titre, detail, className, type = "button", ...props }: OptionCommun & Omit<React.ComponentProps<"button">, "children">) {
  return (
    <button type={type} className={cn(OPTION, !icone && OPTION_SANS_ICONE, className)} {...props}>
      <OptionContenu icone={icone} titre={titre} detail={detail} />
    </button>
  );
}

/** Même choix, qui mène à une page. */
export function OptionLien({ icone, titre, detail, className, ...props }: OptionCommun & Omit<React.ComponentProps<typeof Link>, "children">) {
  return (
    <Link className={cn(OPTION, className)} {...props}>
      <OptionContenu icone={icone} titre={titre} detail={detail} />
    </Link>
  );
}

/**
 * Un choix à cocher d'un panneau (« Garder pour » : plusieurs entreprises) : même allure qu'une Option, le rond devient vert
 * coché quand le choix est pris. Case lue comme telle (role checkbox, aria-checked).
 */
export function OptionCase({
  icone: Icone,
  titre,
  detail,
  coche,
  onBasculer,
  className,
  ...props
}: OptionCommun & { icone: LucideIcon; coche: boolean; onBasculer: () => void } & Omit<React.ComponentProps<"button">, "children" | "onClick" | "role">) {
  return (
    <button type="button" role="checkbox" aria-checked={coche} onClick={onBasculer} className={cn(OPTION, className)} {...props}>
      <span
        aria-hidden
        className={cn("grid size-10 shrink-0 place-items-center rounded-full transition-colors motion-reduce:transition-none", coche ? "bg-action text-sur-action" : "bg-carte-2")}
      >
        {coche ? <Check className="size-5 stroke-[2.6]" /> : <Icone className="size-5 stroke-2" />}
      </span>
      <span className="min-w-0">
        {titre}
        {detail && <span className="mt-0.5 block text-second font-medium text-encre-2">{detail}</span>}
      </span>
    </button>
  );
}
