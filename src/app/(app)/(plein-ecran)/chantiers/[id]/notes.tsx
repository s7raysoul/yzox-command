"use client";

import { Trash2 } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { Bouton } from "@/kit/bouton";
import { ZoneTexte } from "@/kit/champ";
import { addProjectNote, deleteProjectNote, type NoteState } from "@/app/(app)/(plein-ecran)/chantiers/[id]/note-actions";

// Notes de l'équipe sur un chantier (reprises de l'ancienne fiche, mêmes actions serveur) : ajouter une note, supprimer les
// siennes. Visibles par toute l'équipe.

export type NoteLue = { id: string; body: string; created_at: string; author_id: string | null; auteur: string; quand: string };

export function Notes({ projectId, notes, userId }: { projectId: string; notes: NoteLue[]; userId: string }) {
  const [state, formAction, pending] = useActionState<NoteState, FormData>(addProjectNote.bind(null, projectId), null);
  return (
    <div className="flex flex-col gap-3 px-[18px] pb-3">
      <form action={formAction} className="flex flex-col gap-2.5">
        <ZoneTexte
          label="Nouvelle note"
          name="body"
          rows={3}
          required
          maxLength={5000}
          defaultValue={state?.body}
          erreur={state?.error && !pending ? state.error : null}
          placeholder="Appel à l'architecte, visite prévue…"
          aide="Visible par toute l'équipe. Évitez les données personnelles inutiles."
        />
        <Bouton type="submit" variante="secondaire" taille="compacte" enCours={pending} className="self-start">
          {pending ? "Enregistrement…" : "Ajouter la note"}
        </Bouton>
      </form>
      {notes.length > 0 && (
        <ul className="flex flex-col divide-y divide-filet border-t border-filet">
          {notes.map((n) => (
            <li key={n.id} className="py-3">
              <div className="flex items-center justify-between gap-3">
                <p className="text-second text-encre-2">
                  <b className="font-semibold text-encre">{n.auteur}</b>
                  {`, ${n.quand}`}
                </p>
                {n.author_id === userId && <Supprimer noteId={n.id} />}
              </div>
              <p className="mt-0.5 text-courant whitespace-pre-line text-encre [overflow-wrap:anywhere]">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Supprimer({ noteId }: { noteId: string }) {
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  return (
    <span className="flex shrink-0 items-center gap-2">
      {erreur && (
        <span role="alert" className="text-second font-semibold text-erreur">
          {erreur}
        </span>
      )}
      <Bouton
        variante="discret"
        taille="compacte"
        icone={Trash2}
        enCours={pending}
        aria-label="Supprimer cette note"
        onClick={() => {
          if (!confirm("Supprimer cette note ?")) return;
          start(async () => setErreur((await deleteProjectNote(noteId))?.error ?? null));
        }}
      >
        Supprimer
      </Bouton>
    </span>
  );
}
