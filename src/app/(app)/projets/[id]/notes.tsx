import { Avatar } from "@/components/ui/avatar";
import { Panel } from "@/components/ui/panel";
import { formatDateTime, relativeDateTime } from "@/lib/format";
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
    <Panel id="notes" title="Notes de l'équipe" description="Visibles par toute l'équipe. Évitez les données personnelles inutiles.">
      <div className="max-w-3xl space-y-6">
        <NoteForm projectId={projectId} />
        {notes.length > 0 && (
          <ul className="divide-y divide-line border-t border-line">
            {notes.map((n) => {
              const author = n.author_id ? displayName(n.profiles?.full_name) : "Ancien membre";
              return (
                <li key={n.id} className="flex gap-3 py-4 last:pb-0">
                  <Avatar name={author} size="sm" className="mt-0.5" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <p className="text-small">
                        <span className="font-medium text-fg">{author}</span>{" "}
                        <time dateTime={n.created_at} title={formatDateTime(n.created_at) ?? undefined} className="text-muted">
                          {relativeDateTime(n.created_at)}
                        </time>
                      </p>
                      {n.author_id === userId && <DeleteNoteButton noteId={n.id} />}
                    </div>
                    <p className="whitespace-pre-line break-words text-fg-2">{n.body}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Panel>
  );
}
