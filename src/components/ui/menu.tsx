"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "./cn";

// Éléments du menu : actions (menuitem) et choix d'une valeur (menuitemradio, « Je travaille pour »).
const ITEM_SELECTOR = '[role="menuitem"], [role="menuitemradio"]';

function menuItems(list: HTMLElement | null) {
  return [...(list?.querySelectorAll<HTMLElement>(ITEM_SELECTOR) ?? [])];
}

/**
 * Menu déroulant accessible : bouton déclencheur (trigger), éléments role="menuitem" ou "menuitemradio" (liens ou boutons dans children).
 * Flèches haut/bas pour naviguer, Échap ou un élément activé ferment et rendent le focus au bouton, clic à l'extérieur ferme.
 */
export function Menu({
  trigger,
  label,
  placement = "bottom-end",
  className,
  triggerClassName,
  header,
  children,
}: {
  trigger: React.ReactNode;
  /** Nom accessible du bouton déclencheur. */
  label: string;
  /** top-stretch : au-dessus du bouton, à sa largeur exacte (menu du compte dans la barre latérale). */
  placement?: "bottom-end" | "top-start" | "top-stretch";
  className?: string;
  triggerClassName?: string;
  /** Contenu non interactif affiché au-dessus des éléments (hors du role="menu"), ex. nom et e-mail. */
  header?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    menuItems(list.current)[0]?.focus();
    function onPointer(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  function onKeyDown(event: React.KeyboardEvent) {
    const all = menuItems(list.current);
    const index = all.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      button.current?.focus();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      all[(index + 1) % all.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      all[(index - 1 + all.length) % all.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      all[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      all[all.length - 1]?.focus();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      // Sans effet dans un menu vertical, mais elles ne doivent pas atteindre les raccourcis de la page (cartes du Tri).
      event.preventDefault();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <div ref={root} className={cn("relative", className)} onKeyDown={open ? onKeyDown : undefined}>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={label}
        onClick={() => setOpen((value) => !value)}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {open && (
        <div
          // Un clic sur un élément ferme le menu, juste après : un bouton d'envoi garde son formulaire le temps de l'envoyer. Le
          // focus revient au bouton, comme avec Échap : l'élément activé disparaît avec le menu.
          onClick={(event) => {
            if (!(event.target as HTMLElement).closest(ITEM_SELECTOR)) return;
            setTimeout(() => {
              setOpen(false);
              button.current?.focus();
            }, 0);
          }}
          className={cn(
            "absolute z-40 rounded-panel border border-line bg-surface p-1.5 shadow-overlay",
            "motion-safe:animate-[menu-in_150ms_ease-out]",
            // À la largeur du bouton (barre latérale étroite) : éléments en petit texte pour tenir sur une ligne.
            placement === "top-stretch"
              ? "inset-x-0 bottom-full mb-2 origin-bottom [&_[role=menuitem]]:gap-2.5 [&_[role=menuitem]]:text-small"
              : "w-max min-w-56",
            placement === "bottom-end" && "top-full right-0 mt-2 origin-top-right",
            placement === "top-start" && "bottom-full left-0 mb-2 origin-bottom-left",
          )}
        >
          {header && <div className="mb-1 border-b border-line pb-1">{header}</div>}
          <div ref={list} id={menuId} role="menu" aria-label={label}>
            {children}
          </div>
        </div>
      )}
    </div>
  );
}

/** Classes d'un élément de menu (lien ou bouton avec role="menuitem") : 40 px à la souris, 44 px au doigt. */
export const menuItemClass =
  "flex h-(--control-h) w-full items-center gap-3 rounded-[10px] px-3 text-left whitespace-nowrap text-[15px] text-fg-2 hover:bg-surface-2 hover:text-fg focus-visible:bg-accent-soft focus-visible:text-fg focus-visible:outline-offset-[-2px] [&_.lucide]:text-muted focus-visible:[&_.lucide]:text-accent";
