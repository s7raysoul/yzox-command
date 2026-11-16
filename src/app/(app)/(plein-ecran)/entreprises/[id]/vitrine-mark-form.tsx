"use client";

import { Check, Eraser } from "lucide-react";
import { startTransition, useActionState, useId, useState } from "react";
import type { Material } from "@/brand/material";
import { brandColorError, cleanMarkLetters, normalizeHex } from "@/brand/mark";
import { Sceau } from "@/components/ui/sceau";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { Avis } from "@/app/(app)/_outils/avis";
import type { MarkFormState } from "@/app/(app)/(coque)/entreprises/vitrine-actions";

// Boîte et libellé d'un champ v4 (kit/champ.tsx), ici à côté d'un aperçu : le libellé se pose à part.
const inputClass = "min-h-13 w-full min-w-0 rounded-champ border-2 border-filet-fort bg-carte px-4 text-[17px] text-encre placeholder:text-encre-3 transition-colors focus:border-encre focus-visible:outline-none aria-invalid:border-erreur";
const labelClass = "mx-1 block text-second font-semibold text-encre-2";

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
      className="space-y-4"
    >
      <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor={lettersId} className={labelClass}>
            Lettres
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
          <p id={lettersHintId} className="mx-1 mt-1.5 text-second text-encre-2">
            1 à 4 lettres. Sans choix : {defaultLetters}.
          </p>
        </div>

        <div className="min-w-0">
          <label htmlFor={colorId} className={labelClass}>
            Couleur des boutons (facultatif)
          </label>
          <div className="mt-1.5 flex items-center gap-3">
            <input
              type="color"
              aria-label="Choisir la couleur dans le nuancier"
              value={(color ?? DEFAULT_INK).toLowerCase()}
              onChange={(e) => setHex(e.target.value.toUpperCase())}
              className="h-13 w-13 shrink-0 cursor-pointer rounded-champ border-2 border-filet-fort bg-carte p-1 [&::-moz-color-swatch]:rounded-[6px] [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-[6px] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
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
            <p id={colorHintId} role="alert" className="mx-1 mt-1.5 text-second font-semibold text-erreur">
              {colorError}
            </p>
          ) : (
            <p id={colorHintId} className="mx-1 mt-1.5 text-second text-encre-2">
              Sans choix : encre noire.
            </p>
          )}
        </div>
      </fieldset>

      {state?.error && !pending && <Avis ton="erreur">{state.error}</Avis>}
      {state?.message && !pending && <Avis ton="fait">{state.message}</Avis>}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        {/* Secondaire et nommé : « Enregistrer la fiche », collé en bas, est un autre formulaire. */}
        <Bouton type="submit" variante="secondaire" taille="compacte" enCours={pending} icone={Check}>
          {pending ? "Enregistrement…" : "Enregistrer les lettres et la couleur"}
        </Bouton>
        {hex && (
          <Bouton variante="discret" taille="compacte" icone={Eraser} disabled={pending} onClick={() => setHex("")}>
            Revenir à l&apos;encre noire
          </Bouton>
        )}
      </div>
    </form>
  );
}
