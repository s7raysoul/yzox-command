"use client";

import { useActionState, useState, useTransition } from "react";
import { addProjectNote, deleteProjectNote, type NoteState } from "./note-actions";

/** Ajout d'une note : le champ se vide après l'enregistrement et garde le texte en cas d'erreur. */
export function NoteForm({ projectId }: { projectId: string }) {
  const [state, formAction, pending] = useActionState<NoteState, FormData>(addProjectNote.bind(null, projectId), null);

  return (
    <form action={formAction} className="space-y-2">
      <textarea
        name="body"
        rows={3}
        required
        maxLength={5000}
        defaultValue={state?.body}
        aria-label="Nouvelle note"
        placeholder="Appel à l'architecte, visite prévue, information utile pour l'équipe…"
        className="block w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm leading-relaxed text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
        >
          {pending ? "Enregistrement…" : "Ajouter la note"}
        </button>
        {state?.error && !pending && <span role="alert" className="text-sm text-danger">{state.error}</span>}
      </div>
    </form>
  );
}

export function DeleteNoteButton({ noteId }: { noteId: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!confirm("Supprimer cette note ?")) return;
          startTransition(async () => setError((await deleteProjectNote(noteId))?.error ?? null));
        }}
        className="text-xs font-medium text-muted hover:text-danger disabled:opacity-60"
      >
        {pending ? "Suppression…" : "Supprimer"}
      </button>
      {error && (
        <span role="alert" className="text-xs text-danger">
          {error}
        </span>
      )}
    </span>
  );
}
