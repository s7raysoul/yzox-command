"use client";

import { X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { cn } from "./cn";

// Panneau v4 : au téléphone, il monte du bas (coins de 28 px, poignée) et laisse voir la page dessous ; sur ordinateur, il
// s'ouvre au milieu de l'écran. Fenêtre native (<dialog> + showModal) : le reste de la page devient inerte, Échap ferme, un
// appui sur le voile ferme. Un panneau pose une seule question ; ses choix sont des Option ou des Bouton larges.

export function Panneau({
  ouvert,
  onFermer,
  titre,
  intro,
  verrouille = false,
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
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titreId = useId();
  const introId = useId();
  const onFermerRef = useRef(onFermer);

  useEffect(() => {
    onFermerRef.current = onFermer;
  }, [onFermer]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (ouvert && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    if (!ouvert && dialog.open) dialog.close();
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
        if (verrouille && ouvert) return event.currentTarget.showModal();
        onFermerRef.current();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !verrouille) event.currentTarget.close();
      }}
      className={cn(
        "overflow-hidden bg-panneau p-0 text-encre shadow-flottante backdrop:bg-(--voile)",
        // Téléphone : collé en bas, toute la largeur, 88 % de la hauteur au plus.
        "mx-auto mt-auto mb-0 max-h-[88dvh] w-full max-w-none rounded-t-panneau",
        // Ordinateur : au milieu.
        "lg:my-auto lg:max-h-[80dvh] lg:w-[calc(100%-48px)] lg:max-w-[520px] lg:rounded-panneau",
        className,
      )}
    >
      <div className="flex max-h-[inherit] flex-col">
        <div className="relative shrink-0 px-5 pt-2.5 lg:pt-6">
          <span aria-hidden className="mx-auto mb-3.5 block h-[5px] w-10 rounded-full bg-filet lg:hidden" />
          <button
            type="button"
            onClick={() => ref.current?.close()}
            disabled={verrouille}
            aria-label="Fermer"
            title="Fermer"
            className="absolute top-2 right-3 grid size-12 place-items-center rounded-full text-encre-2 hover:bg-carte-2 hover:text-encre disabled:opacity-45 lg:top-4"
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
        <div className="min-h-0 overflow-y-auto px-4 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] lg:px-5 lg:pb-6">{children}</div>
      </div>
    </dialog>
  );
}

const OPTION =
  "flex min-h-15 w-full items-center gap-3.5 rounded-champ px-1.5 py-2 text-left text-[17px] font-semibold text-encre transition-colors hover:bg-carte-2 disabled:cursor-not-allowed disabled:opacity-45";

type OptionCommun = {
  icone: LucideIcon;
  titre: string;
  /** Ce qui se passe ensuite, en une ligne grise. */
  detail?: string;
};

function OptionContenu({ icone: Icone, titre, detail }: OptionCommun) {
  return (
    <>
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-carte-2">
        <Icone className="size-5 stroke-2" />
      </span>
      <span className="min-w-0">
        {titre}
        {detail && <span className="mt-0.5 block text-second font-medium text-encre-2">{detail}</span>}
      </span>
    </>
  );
}

/** Un choix d'un panneau : rond gris à icône, choix en gras, conséquence dessous. */
export function Option({ icone, titre, detail, className, type = "button", ...props }: OptionCommun & Omit<React.ComponentProps<"button">, "children">) {
  return (
    <button type={type} className={cn(OPTION, className)} {...props}>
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
