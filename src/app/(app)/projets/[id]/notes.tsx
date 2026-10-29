import { formatDateTime } from "@/lib/format";
import { displayName } from "@/team/rules";
import { DeleteNoteButton, NoteForm } from "./note-form";

export type ProjectNote = {
  id: string;
  body: string;
  created_at: string;
  author_id: string | null;
  profiles: { full_name: string | null } | null;
};

/** Notes de l'équipe sur le projet, les plus récentes d'abord ; chacun peut supprimer les siennes. */
export function ProjectNotes({ projectId, notes, userId }: { projectId: string; notes: ProjectNote[]; userId: string }) {
  return (
    <section id="notes" className="min-w-0 scroll-mt-24 space-y-4 rounded-2xl border border-line bg-surface p-5">
      <div>
        <h2 className="font-semibold">Notes de l&apos;équipe</h2>
        <p className="mt-1 text-sm text-muted">Visibles par toute l&apos;équipe. Évitez les données personnelles inutiles.</p>
      </div>
      <NoteForm projectId={projectId} />
      {notes.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {notes.map((n) => (
            <li key={n.id} className="space-y-1 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="text-sm">
                  <span className="font-medium">{n.author_id ? displayName(n.profiles?.full_name) : "Ancien membre"}</span>
                  <span className="text-muted"> · {formatDateTime(n.created_at)}</span>
                </p>
                {n.author_id === userId && <DeleteNoteButton noteId={n.id} />}
              </div>
              <p className="text-sm whitespace-pre-line break-words text-fg-2">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
