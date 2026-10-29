"use client";

import { startTransition, useActionState } from "react";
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
        className="block w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2 disabled:opacity-60"
        >
          {pending ? "Enregistrement…" : "Enregistrer les notes"}
        </button>
        {state?.message && !pending && (
          <span role="status" className="text-sm text-success">
            {state.message}
          </span>
        )}
        {state?.error && !pending && (
          <span role="alert" className="text-sm text-danger">
            {state.error}
          </span>
        )}
      </div>
    </form>
  );
}
