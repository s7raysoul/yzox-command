"use client";

import { Check, Eraser } from "lucide-react";
import { startTransition, useActionState, useId, useState } from "react";
import type { Material } from "@/brand/material";
import { brandColorError, cleanMarkLetters, normalizeHex } from "@/brand/mark";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { FormMessage, inputClass, labelClass } from "@/components/ui/field";
import { Sceau } from "@/components/ui/sceau";
import type { MarkFormState } from "../vitrine-actions";

// Encre noire des boutons du devis quand aucune couleur n'est choisie (valeur par défaut de la portée .vitrine).
const DEFAULT_INK = "#17191c";

/** Lettres du sceau et couleur des boutons de la page du devis, avec l'aperçu du sceau pendant la saisie. */
export function VitrineMarkForm({
  action,
  letters,
  defaultLetters,
  material,
  brandColor,
}: {
  action: (state: MarkFormState, formData: FormData) => Promise<MarkFormState>;
  letters: string | null;
  defaultLetters: string;
  material: Material;
  brandColor: string | null;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const [lettersValue, setLettersValue] = useState(letters ?? "");
  const [hex, setHex] = useState(brandColor ?? "");
  const lettersId = useId();
  const lettersHintId = useId();
  const colorId = useId();
  const colorHintId = useId();
  const color = normalizeHex(hex);
  // Couleur lisible mais trop claire : dit tout de suite ; une saisie incomplète n'est vérifiée qu'à l'enregistrement.
  const colorError = color ? brandColorError(color) : null;

  return (
    <form
      action={formAction}
      // Soumission manuelle : évite que React vide le formulaire après l'enregistrement.
      onSubmit={(e) => {
        e.preventDefault();
        // Couleur trop claire déjà signalée sous le champ : pas d'aller-retour pour le même message.
        if (colorError) return document.getElementById(colorId)?.focus();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      noValidate
      className="space-y-5"
    >
      <fieldset disabled={pending} className="grid gap-5 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor={lettersId} className={labelClass}>
            Lettres du sceau
          </label>
          <div className="mt-1.5 flex items-center gap-3">
            <Sceau letters={cleanMarkLetters(lettersValue) ?? defaultLetters} material={material} size={40} />
            <input
              id={lettersId}
              name="mark_letters"
              maxLength={4}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder={defaultLetters}
              aria-describedby={lettersHintId}
              value={lettersValue}
              onChange={(e) => setLettersValue(e.target.value.toUpperCase())}
              className={cn(inputClass, "tabular-nums")}
            />
          </div>
          <p id={lettersHintId} className="mt-1.5 text-small text-muted">
            1 à 4 lettres. Par défaut : {defaultLetters}.
          </p>
        </div>

        <div className="min-w-0">
          <label htmlFor={colorId} className={labelClass}>
            Couleur des boutons de vos devis<span className="font-normal text-muted"> (facultatif)</span>
          </label>
          <div className="mt-1.5 flex items-center gap-3">
            <input
              type="color"
              aria-label="Choisir la couleur dans le nuancier"
              value={(color ?? DEFAULT_INK).toLowerCase()}
              onChange={(e) => setHex(e.target.value.toUpperCase())}
              className="h-(--control-h) w-12 shrink-0 cursor-pointer rounded-control border border-line-strong bg-surface p-1 [&::-moz-color-swatch]:rounded-[6px] [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-[6px] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
            />
            <input
              id={colorId}
              name="brand_color"
              maxLength={7}
              autoComplete="off"
              spellCheck={false}
              placeholder="Encre noire"
              aria-describedby={colorHintId}
              aria-invalid={colorError ? true : undefined}
              value={hex}
              onChange={(e) => setHex(e.target.value.toUpperCase())}
              className={cn(inputClass, "tabular-nums")}
            />
          </div>
          {colorError ? (
            <p id={colorHintId} role="alert" className="mt-1.5 text-small text-danger">
              {colorError}
            </p>
          ) : (
            <p id={colorHintId} className="mt-1.5 text-small text-muted">
              Par défaut : encre noire.
            </p>
          )}
        </div>
      </fieldset>

      {state?.error && !pending && <FormMessage>{state.error}</FormMessage>}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        {/* Secondaire et nommé : au téléphone, le principal « Enregistrer » collé en bas de l'écran est celui de la fiche. */}
        <Button type="submit" loading={pending} icon={<Check aria-hidden />} className="max-sm:w-full">
          {pending ? "Enregistrement…" : "Enregistrer le sceau et la couleur"}
        </Button>
        {hex && (
          <Button icon={<Eraser aria-hidden />} disabled={pending} onClick={() => setHex("")} className="max-sm:w-full">
            Rétablir l&apos;encre noire
          </Button>
        )}
        {state?.message && !pending && (
          <span role="status" className="text-small text-success">
            {state.message}
          </span>
        )}
      </div>
    </form>
  );
}
