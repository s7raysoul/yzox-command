"use client";

import { Trash2 } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { textareaClass } from "@/components/ui/field";
import { addProjectNote, deleteProjectNote, type NoteState } from "@/app/(app)/(plein-ecran)/chantiers/[id]/note-actions";

/** Ajout d'une note : le champ se vide après l'enregistrement et garde le texte en cas d'erreur. */
export function NoteForm({ projectId }: { projectId: string }) {
  const [state, formAction, pending] = useActionState<NoteState, FormData>(addProjectNote.bind(null, projectId), null);

  return (
    <form action={formAction} className="space-y-3">
      <textarea
        name="body"
        rows={3}
        required
        maxLength={5000}
        defaultValue={state?.body}
        aria-label="Nouvelle note"
        aria-invalid={state?.error && !pending ? true : undefined}
        placeholder="Appel à l'architecte, visite prévue, information utile pour l'équipe…"
        className={textareaClass}
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Button type="submit" loading={pending}>
          {pending ? "Enregistrement…" : "Ajouter la note"}
        </Button>
        {state?.error && !pending && (
          <span role="alert" className="text-small text-danger">
            {state.error}
          </span>
        )}
      </div>
    </form>
  );
}

export function DeleteNoteButton({ noteId }: { noteId: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="inline-flex items-center gap-2">
      {error && (
        <span role="alert" className="text-small text-danger">
          {error}
        </span>
      )}
      <Button
        variant="ghost"
        size="sm"
        icon={<Trash2 aria-hidden />}
        loading={pending}
        className="-my-1 -mr-2"
        onClick={() => {
          if (!confirm("Supprimer cette note ?")) return;
          startTransition(async () => setError((await deleteProjectNote(noteId))?.error ?? null));
        }}
      >
        {pending ? "Suppression…" : "Supprimer"}
      </Button>
    </span>
  );
}
