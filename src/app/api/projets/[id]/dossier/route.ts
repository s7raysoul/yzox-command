import Anthropic from "@anthropic-ai/sdk";
import { NextResponse, type NextRequest } from "next/server";
import { DOSSIER_MODEL, extractDossier } from "@/dossiers/extract";
import { MAX_UPLOAD_BYTES, prepareDocuments } from "@/dossiers/files";
import type { Json } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";

// La lecture d'un gros dossier par l'IA peut prendre plusieurs minutes.
export const maxDuration = 900;

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return error("Session expirée : reconnectez-vous.", 401);
  if (!process.env.ANTHROPIC_API_KEY) return error("Clé API Anthropic manquante dans .env.local.", 503);

  const { data: project } = await supabase
    .from("projects")
    .select("id, title, description, canton, commune")
    .eq("id", id)
    .maybeSingle();
  if (!project) return error("Projet introuvable.", 404);

  const form = await request.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return error("Aucun fichier reçu.", 400);
  const total = files.reduce((sum, f) => sum + f.size, 0);
  if (total > MAX_UPLOAD_BYTES) return error("Dossier trop volumineux (50 Mo maximum).", 413);

  const uploads = await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
  const { documents, reports } = await prepareDocuments(uploads);

  const base = {
    project_id: id,
    files: reports as unknown as NonNullable<Json>,
    extraction: null,
    model: DOSSIER_MODEL,
    uploaded_by: user.id,
  };
  if (documents.length === 0) {
    const message = "Aucun document lisible (PDF, Word, Excel ou texte) dans les fichiers déposés.";
    await supabase.from("tender_dossiers").upsert({ ...base, status: "error", error: message });
    return error(message, 422);
  }
  await supabase.from("tender_dossiers").upsert({ ...base, status: "processing", error: null });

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
      .eq("project_id", id);
    return NextResponse.json({ status: "done" });
  } catch (e) {
    const message =
      e instanceof Anthropic.APIError ? `Erreur du service d'IA (${e.status ?? "réseau"}) : réessayez.` : (e as Error).message;
    await supabase.from("tender_dossiers").update({ status: "error", error: message }).eq("project_id", id);
    return error(message, 502);
  }
}
