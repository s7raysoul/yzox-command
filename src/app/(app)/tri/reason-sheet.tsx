"use client";

import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Field, textareaClass } from "@/components/ui/field";
import type { TriageReason } from "./actions";

export const REASON_OPTIONS: { value: Exclude<TriageReason, "autre">; label: string; tenderOnly?: boolean }[] = [
  { value: "trop_petit", label: "Trop petit" },
  { value: "trop_loin", label: "Trop loin" },
  { value: "pas_notre_metier", label: "Pas notre métier" },
  { value: "deja_attribue", label: "Entreprise ou installateur déjà choisi" },
  { value: "carnet_plein", label: "Carnet de commandes plein" },
  { value: "delai_trop_court", label: "Délai trop court", tenderOnly: true },
];

/** Bouton d'option pleine largeur de 48 px (feuilles du tri). */
export const sheetOptionClass =
  "flex min-h-12 w-full items-center justify-between gap-3 rounded-control border border-line-strong bg-surface px-4 py-2.5 text-left text-[15px] font-medium text-fg transition-colors hover:border-faint hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-50";

/**
 * Feuille « Pourquoi écarter ce chantier ? » : un motif d'un toucher, ou « Autre… » avec une précision facultative.
 * Ne décide rien elle-même : onChoose reçoit le motif (le tri l'applique tout de suite, la fiche projet aussi).
 * tender : appel d'offres (« Délai trop court » proposé).
 */
export function ReasonSheet({
  open,
  onClose,
  onChoose,
  tender,
}: {
  open: boolean;
  onClose: () => void;
  onChoose: (reason: TriageReason, note: string | null) => void;
  tender: boolean;
}) {
  const [other, setOther] = useState(false);
  const [note, setNote] = useState("");

  function close() {
    setOther(false);
    setNote("");
    onClose();
  }

  function choose(reason: TriageReason, text: string | null) {
    setOther(false);
    setNote("");
    onChoose(reason, text);
  }

  return (
    <Sheet open={open} onClose={close} title="Pourquoi écarter ce chantier ?" description="Votre réponse sert à mieux cibler les prochains.">
      <div className="min-h-0 overflow-y-auto px-5 pt-4 pb-5">
        {other ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              choose("autre", note.trim() || null);
            }}
          >
            <Field label="Précisez" optional hint="Touchez le micro du clavier pour dicter.">
              <textarea
                autoFocus
                name="note"
                rows={3}
                maxLength={500}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                className={textareaClass}
              />
            </Field>
            <Button type="submit" variant="primary" className="h-12 w-full">
              Écarter
            </Button>
          </form>
        ) : (
          <ul className="space-y-2">
            {REASON_OPTIONS.filter((option) => tender || !option.tenderOnly).map((option) => (
              <li key={option.value}>
                <button type="button" className={sheetOptionClass} onClick={() => choose(option.value, null)}>
                  {option.label}
                </button>
              </li>
            ))}
            <li>
              <button type="button" className={sheetOptionClass} onClick={() => setOther(true)}>
                Autre…
                <ChevronRight className="size-4 text-muted" aria-hidden />
              </button>
            </li>
          </ul>
        )}
        <Button variant="ghost" className="mt-3 w-full" onClick={close}>
          Annuler
        </Button>
      </div>
    </Sheet>
  );
}
