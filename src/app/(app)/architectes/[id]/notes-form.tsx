"use client";

import { startTransition, useActionState } from "react";
import { Button } from "@/components/ui/button";
import { textareaClass } from "@/components/ui/field";
import { saveArchitectNotes } from "../actions";

export function NotesForm({ architectId, notes }: { architectId: string; notes: string | null }) {
  const [state, formAction, pending] = useActionState(saveArchitectNotes.bind(null, architectId), null);

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="space-y-3"
    >
      <textarea
        name="notes"
        rows={6}
        maxLength={5000}
        defaultValue={notes ?? ""}
        aria-label="Notes"
        placeholder="Interlocuteur habituel, préférences, chantiers réalisés ensemble…"
        className={textareaClass}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={pending}>
          {pending ? "Enregistrement…" : "Enregistrer les notes"}
        </Button>
        {state?.message && !pending && (
          <span role="status" className="text-small text-success">
            {state.message}
          </span>
        )}
        {state?.error && !pending && (
          <span role="alert" className="text-small text-danger">
            {state.error}
          </span>
        )}
      </div>
    </form>
  );
}
