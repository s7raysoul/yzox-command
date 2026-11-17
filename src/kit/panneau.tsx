"use client";

import { Check, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { cn } from "./cn";

// Panneau v4 : au téléphone, il monte du bas (coins de 28 px, poignée) et laisse voir la page dessous ; sur ordinateur, il
// s'ouvre au milieu de l'écran. Fenêtre native (<dialog> + showModal) : le reste de la page devient inerte, Échap ferme, un
// appui sur le voile ferme. Un panneau pose une seule question ; ses choix sont des Option ou des Bouton larges.
// Clavier ouvert au téléphone : le panneau se pose au-dessus et tient dans la partie visible ; sous HAUTEUR_COURTE de hauteur
// visible, le pied (les boutons) n'est plus fixé en bas : il suit le contenu, qui garde ainsi toute la place pour écrire, et
// on l'atteint en faisant défiler le panneau.

/** Hauteur visible (px) sous laquelle le pied défile avec le contenu : un téléphone clavier ouvert, un très petit écran. */
export const HAUTEUR_COURTE = 560;

export function Panneau({
  ouvert,
  onFermer,
  titre,
  intro,
  verrouille = false,
  pied,
  className,
  children,
}: {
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

  // Hauteur visible trop courte (clavier ouvert au téléphone, petit écran) : le pied défile avec le contenu.
  const [court, setCourt] = useState(false);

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
    function suivre() {
      const zoome = visible.scale > 1.01;
      const bas = zoome ? 0 : Math.max(0, Math.round(window.innerHeight - visible.height - visible.offsetTop));
      dialog!.style.setProperty("--panneau-bas", `${bas}px`);
      if (zoome) dialog!.style.removeProperty("--panneau-visible");
      else dialog!.style.setProperty("--panneau-visible", `${Math.round(visible.height)}px`);
      setCourt(!zoome && visible.height < HAUTEUR_COURTE);
    }
    suivre();
    visible.addEventListener("resize", suivre);
    visible.addEventListener("scroll", suivre);
    return () => {
      visible.removeEventListener("resize", suivre);
      visible.removeEventListener("scroll", suivre);
      dialog.style.removeProperty("--panneau-bas");
      dialog.style.removeProperty("--panneau-visible");
      setCourt(false);
    };
  }, [ouvert]);

  const piedQuiDefile = court && Boolean(pied);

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
      onCancel={(event) => {
        if (verrouille) event.preventDefault();
      }}
      onClose={(event) => {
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
      {/* Court (clavier) : tout le panneau défile d'un bloc, le pied après le contenu ; sinon seul le contenu défile. */}
      <div data-court={piedQuiDefile ? "" : undefined} className={cn("flex max-h-[inherit] flex-col", piedQuiDefile && "overflow-y-auto overscroll-contain")}>
        <div className="relative shrink-0 pt-2.5 pr-[max(1.25rem,env(safe-area-inset-right))] pl-[max(1.25rem,env(safe-area-inset-left))] lg:px-5 lg:pt-6">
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
          <h2 id={titreId} className="mr-12 ml-1 text-titre-panneau font-bold">
            {titre}
          </h2>
          {intro && (
            <p id={introId} className="mx-1 mt-1.5 text-courant text-encre-2">
              {intro}
            </p>
          )}
        </div>
        <div
          className={cn(
            piedQuiDefile ? "shrink-0" : "min-h-0 overflow-y-auto",
            "pt-4 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] lg:px-5",
            pied ? "pb-3" : "pb-[calc(1.5rem+env(safe-area-inset-bottom))] lg:pb-6",
          )}
        >
          {children}
        </div>
        {pied && (
          <div className="shrink-0 border-t border-filet bg-panneau pt-3 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(1rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] lg:px-5 lg:pb-5">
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
