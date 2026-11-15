"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";

export type NoteState = { error?: string; message?: string; body?: string } | null;

const NOTE_MAX = 5000;

/** Note de l'équipe sur un projet, signée par l'utilisateur connecté (la base refuse un autre auteur). */
export async function addProjectNote(projectId: string, _prev: NoteState, formData: FormData): Promise<NoteState> {
  const { supabase, user } = await requireUser();
  const body = String(formData.get("body") ?? "").trim();
  if (!UUID_RE.test(projectId)) return { error: "Projet introuvable.", body };
  if (!body) return { error: "Écrivez d'abord la note." };
  if (body.length > NOTE_MAX) return { error: `${NOTE_MAX} caractères au maximum.`, body };

  const { error } = await supabase.from("project_notes").insert({ project_id: projectId, author_id: user.id, body });
  if (error) return { error: "La note n'a pas pu être enregistrée.", body };
  revalidatePath(`/projets/${projectId}`);
  revalidatePath(`/chantiers/${projectId}`);
  return { message: "Note ajoutée." };
}

/** Suppression d'une de ses propres notes. */
export async function deleteProjectNote(noteId: string): Promise<NoteState> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(noteId)) return { error: "Note introuvable." };
  const { data, error } = await supabase.from("project_notes").delete().eq("id", noteId).eq("author_id", user.id).select("project_id");
  if (error || !data?.length) return { error: "Note introuvable, ou écrite par un autre membre." };
  revalidatePath(`/projets/${data[0].project_id}`);
  revalidatePath(`/chantiers/${data[0].project_id}`);
  return { message: "Note supprimée." };
}
