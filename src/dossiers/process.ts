import Anthropic from "@anthropic-ai/sdk";
import type { Json } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { DOSSIER_MODEL, extractDossier } from "./extract";
import { prepareDocuments } from "./files";

export const DOSSIER_BUCKET = "dossiers";

/**
 * Lit un dossier déposé dans le stockage, établit la fiche avec l'IA, puis supprime les fichiers :
 * seuls la fiche et la liste des fichiers lus sont conservés.
 */
export async function processDossier(projectId: string, paths: string[], userId: string | null) {
  const supabase = createAdminClient();
  const storage = supabase.storage.from(DOSSIER_BUCKET);

  try {
    const { data: project } = await supabase
      .from("projects")
      .select("title, description, canton, commune")
      .eq("id", projectId)
      .maybeSingle();
    if (!project) throw new Error("Projet introuvable.");

    const uploads = await Promise.all(
      paths.map(async (path) => {
        const { data, error } = await storage.download(path);
        if (error || !data) throw new Error(`Fichier introuvable : ${path.split("/").pop()}`);
        return { name: path.split("/").pop()!, data: new Uint8Array(await data.arrayBuffer()) };
      }),
    );
    const { documents, reports } = await prepareDocuments(uploads);
    const base = { project_id: projectId, files: reports as unknown as NonNullable<Json>, model: DOSSIER_MODEL, uploaded_by: userId };

    if (documents.length === 0) {
      const message = "Aucun document lisible (PDF, Word, Excel ou texte) dans les fichiers déposés.";
      await supabase.from("tender_dossiers").upsert({ ...base, status: "error", error: message, extraction: null });
      throw new Error(message);
    }
    await supabase.from("tender_dossiers").upsert({ ...base, status: "processing", error: null, extraction: null });

    const { data: companies } = await supabase
      .from("companies")
      .select("name, activity_description, cfc_codes")
      .eq("is_active", true)
      .order("name");

    try {
      const result = await extractDossier(
        documents,
        { title: project.title ?? project.description, canton: project.canton, commune: project.commune },
        companies ?? [],
      );
      await supabase
        .from("tender_dossiers")
        .update({
          status: "done",
          extraction: result.extraction as unknown as Json,
          model: result.model,
          input_tokens: result.usage.input,
          output_tokens: result.usage.output,
        })
        .eq("project_id", projectId);
      return { files: reports.length, read: documents.length };
    } catch (e) {
      const message =
        e instanceof Anthropic.APIError ? `Erreur du service d'IA (${e.status ?? "réseau"}) : réessayez.` : (e as Error).message;
      await supabase.from("tender_dossiers").update({ status: "error", error: message }).eq("project_id", projectId);
      throw new Error(message);
    }
  } finally {
    await storage.remove(paths);
  }
}
