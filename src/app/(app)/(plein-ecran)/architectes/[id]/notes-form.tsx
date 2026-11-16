"use client";

import { startTransition, useActionState } from "react";
import { Bouton } from "@/kit/bouton";
import { ZoneTexte } from "@/kit/champ";
import { RetourAction } from "@/app/(app)/_outils/avis";
import { saveArchitectNotes } from "@/app/(app)/(coque)/architectes/actions";

/** Notes de l'équipe sur un bureau (saveArchitectNotes, telle quelle). */
export function NotesForm({ architectId, notes }: { architectId: string; notes: string | null }) {
  const [state, formAction, pending] = useActionState(saveArchitectNotes.bind(null, architectId), null);

  return (
    <form
      action={formAction}
      // Soumission manuelle : React ne vide pas la zone de texte quand l'enregistrement échoue.
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="space-y-3 px-[18px] pb-3"
    >
      <ZoneTexte
        label="Notes"
        name="notes"
        rows={5}
        maxLength={5000}
        defaultValue={notes ?? ""}
        placeholder="Interlocuteur habituel, préférences, chantiers faits ensemble…"
        aide="Toute l'équipe les lit : restez factuels."
      />
      <RetourAction etat={state} enCours={pending} />
      <Bouton type="submit" variante="secondaire" taille="compacte" enCours={pending}>
        {pending ? "Enregistrement…" : "Enregistrer les notes"}
      </Bouton>
    </form>
  );
}
