"use client";

import { ChevronRight, Info } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Field, textareaClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { avisEcarter } from "@/triage/liasses";
import type { TriageReason } from "./actions";

export const REASON_OPTIONS: { value: Exclude<TriageReason, "autre">; label: string; tenderOnly?: boolean }[] = [
  { value: "trop_petit", label: "Trop petit" },
  { value: "trop_loin", label: "Trop loin" },
  { value: "pas_notre_metier", label: "Pas notre métier" },
  { value: "deja_attribue", label: "Entreprise ou installateur déjà choisi" },
  { value: "carnet_plein", label: "Carnet de commandes plein" },
  { value: "delai_trop_court", label: "Délai trop court", tenderOnly: true },
];

/** Bouton d'option pleine largeur de 48 px (feuilles du tri : retour de la messagerie). */
export const sheetOptionClass =
  "flex min-h-12 w-full items-center justify-between gap-3 rounded-control border border-line-strong bg-surface px-4 py-2.5 text-left text-[15px] font-medium text-fg transition-colors hover:border-faint hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-50";

/** Option de décision de 64 px (motif d'écartement, « Plus tard ») : au pouce, le choix tient sans viser. */
export const sheetChoiceClass =
  "flex min-h-16 w-full items-center justify-between gap-3 rounded-control border border-line-strong bg-surface px-4 py-2.5 text-left text-[15px] font-medium text-fg transition-colors hover:border-faint hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-50";

/**
 * Boutons secondaires de la barre du pouce (Tri, fiche du lieu) : sous 400 px, « Plus tard » ne tient pas à côté de son icône
 * dans un tiers de la barre (57 px pour 62 à 390 px) ; les deux secondaires y perdent leur icône, le mot reste entier.
 */
export const SANS_ICONE_ETROIT = "max-[400px]:[&>svg]:hidden";

/** Libellé d'un motif en minuscule, pour « Écarté : trop loin. » et « Comme la précédente : trop loin ». */
export function reasonLabel(reason: TriageReason) {
  const label = REASON_OPTIONS.find((option) => option.value === reason)?.label;
  return label ? label.charAt(0).toLowerCase() + label.slice(1) : null;
}

/**
 * Feuille « Pourquoi écarter ce chantier ? » : un motif d'un toucher, ou « Autre… » avec une précision facultative.
 * Ne décide rien elle-même : onChoose reçoit le motif (le tri l'applique tout de suite, la fiche projet aussi).
 * tender : appel d'offres (« Délai trop court » proposé). dernier : motif du dernier écartement du jour, proposé en tête
 * (« Comme la précédente : trop loin »), sauf « Délai trop court » sur une enquête.
 * partage (Tri filtré, carte qui concerne aussi d'autres entreprises) : l'avis « la décision vaut pour toutes » en tête,
 * « Le laisser aux autres entreprises » en premier (onLaisser : rien n'est écrit) et « Aucune de ces entreprises n'a ce
 * métier » pour « Pas notre métier ». Sans partage (fiche du lieu, « Toutes les entreprises »), la feuille de v3.4.
 */
export function ReasonSheet({
  open,
  onClose,
  onChoose,
  tender,
  dernier = null,
  partage = null,
  onLaisser,
}: {
  open: boolean;
  onClose: () => void;
  onChoose: (reason: TriageReason, note: string | null) => void;
  tender: boolean;
  dernier?: Exclude<TriageReason, "autre"> | null;
  /** Noms courts des autres entreprises concernées par la carte. */
  partage?: { autres: readonly string[] } | null;
  onLaisser?: () => void;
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

  function laisser() {
    setOther(false);
    setNote("");
    onLaisser?.();
  }

  const options = REASON_OPTIONS.filter((option) => tender || !option.tenderOnly);
  const previous = dernier && options.some((option) => option.value === dernier) ? reasonLabel(dernier) : null;
  const avis = partage ? avisEcarter(partage.autres) : null;

  return (
    <Sheet open={open} onClose={close} title="Pourquoi écarter ce chantier ?" description="Votre réponse sert à mieux cibler les prochains.">
      <div className="min-h-0 overflow-y-auto px-5 pt-4 pb-5">
        {avis && (
          <Notice icon={<Info aria-hidden />} className="mb-3 text-fg">
            {avis}
          </Notice>
        )}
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
            {avis && onLaisser && (
              <li>
                <button type="button" className={sheetChoiceClass} onClick={laisser}>
                  <span className="min-w-0">
                    <span className="block">Le laisser aux autres entreprises</span>
                    <span className="mt-0.5 block text-small font-normal text-muted">
                      Rien n&apos;est enregistré&nbsp;: il reste dans le Tri de chacune, le vôtre compris.
                    </span>
                  </span>
                </button>
              </li>
            )}
            {dernier && previous && (
              <li>
                <button type="button" className={sheetChoiceClass} onClick={() => choose(dernier, null)}>
                  Comme la précédente : {previous}
                </button>
              </li>
            )}
            {options.map((option) => (
              <li key={option.value}>
                <button type="button" className={sheetChoiceClass} onClick={() => choose(option.value, null)}>
                  {/* Carte partagée : le motif vaut pour toutes ses entreprises (valeur et libellé du registre inchangés). */}
                  {avis && option.value === "pas_notre_metier" ? "Aucune de ces entreprises n'a ce métier" : option.label}
                </button>
              </li>
            ))}
            <li>
              <button type="button" className={sheetChoiceClass} onClick={() => setOther(true)}>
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
