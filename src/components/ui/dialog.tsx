"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { cn } from "./cn";

type ModalProps = {
  open: boolean;
  onClose: () => void;
  /** Titre lu par les lecteurs d'écran ; visible sauf hideTitle (sans bouton de fermeture : à fournir dans le contenu). */
  title: string;
  hideTitle?: boolean;
  description?: React.ReactNode;
  /** Action en cours (envoi) : ni Échap, ni le clic sur le fond, ni la croix ne ferment la fenêtre. */
  locked?: boolean;
  className?: string;
  children: React.ReactNode;
};

/**
 * Fenêtre modale native (<dialog> + showModal) : le reste de la page devient inerte (focus gardé dedans),
 * Échap ferme, clic sur le fond ferme. Le défilement de la page est bloqué tant qu'elle est ouverte (globals.css).
 */
function Modal({ open, onClose, title, hideTitle, description, locked, className, children, motion, panelClassName }: ModalProps & { motion: "scale" | "slide"; panelClassName: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Champ marqué data-autofocus (ex. recherche) plutôt que le premier bouton.
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      data-motion={motion}
      aria-labelledby={titleId}
      aria-describedby={description && !hideTitle ? descriptionId : undefined}
      aria-modal="true"
      onCancel={(event) => {
        if (locked) event.preventDefault();
      }}
      onClose={(event) => {
        // Échap répété peut fermer sans « cancel » annulable (navigateur) : la fenêtre verrouillée est rouverte.
        if (locked && open) return event.currentTarget.showModal();
        onCloseRef.current();
      }}
      onClick={(event) => {
        // Clic sur le fond (hors du contenu) : ferme.
        if (event.target === event.currentTarget && !locked) event.currentTarget.close();
      }}
      className={cn("overflow-hidden border-line bg-surface p-0 text-fg shadow-overlay", panelClassName, className)}
    >
      <div className="flex h-full max-h-[inherit] min-h-0 flex-col">
        {hideTitle ? (
          <h2 id={titleId} className="sr-only">
            {title}
          </h2>
        ) : (
          <div className="flex items-start justify-between gap-4 px-5 pt-4">
            <div className="min-w-0 pt-1.5">
              <h2 id={titleId} className="font-display text-section">
                {title}
              </h2>
              {description && (
                <p id={descriptionId} className="mt-0.5 text-small text-muted">
                  {description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => ref.current?.close()}
              disabled={locked}
              className="-mr-2 grid size-(--control-h) shrink-0 place-items-center rounded-control text-muted hover:bg-surface-2 hover:text-fg disabled:pointer-events-none disabled:opacity-50"
            >
              <X aria-hidden />
              <span className="sr-only">Fermer</span>
            </button>
          </div>
        )}
        {children}
      </div>
    </dialog>
  );
}

/** Fenêtre centrée (confirmation, petit formulaire, palette de commandes). */
export function Dialog(props: ModalProps) {
  return (
    <Modal
      {...props}
      motion="scale"
      panelClassName="mx-auto mt-[12vh] mb-auto max-h-[76vh] w-[calc(100%-32px)] max-w-[600px] rounded-panel border"
    />
  );
}

/** Feuille qui monte du bas de l'écran (menus du téléphone). */
export function Sheet(props: ModalProps) {
  return (
    <Modal
      {...props}
      motion="slide"
      panelClassName="mx-auto mt-auto mb-0 max-h-[85dvh] w-full max-w-[560px] rounded-t-panel border-x border-t pb-[env(safe-area-inset-bottom)]"
    />
  );
}
