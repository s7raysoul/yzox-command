import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { PRICE_BUCKET, loadPriceItems } from "./library";
import { ESTIMATE_MODEL, matchPositions } from "./match";
import { lireBordereau } from "./lecture";
import { estimateTotal } from "./positions";

type Admin = SupabaseClient<Database>;

export const MAX_ESTIMATE_FILE_BYTES = 20 * 1024 * 1024;

/**
 * Tâche « estimate » : lit la série de prix déposée, rapproche ses positions de la bibliothèque de prix de l'entreprise
 * avec l'IA, puis enregistre le chiffrage (un par projet et entreprise). Le fichier est toujours supprimé du stockage.
 */
export async function runEstimate(
  admin: Admin,
  { projectId, companyId, path }: { projectId: string; companyId: string; path: string },
  userId: string | null,
) {
  const deadline = Date.now() + 11 * 60_000;
  const storage = admin.storage.from(PRICE_BUCKET);
  const fileName = path.split("/").pop() ?? "serie-de-prix";
  let estimateId: string | null = null;
  const setError = async (message: string) => {
    if (estimateId) await admin.from("estimates").update({ status: "error", error: message }).eq("id", estimateId);
  };

  try {
    const { data: estimate, error } = await admin
      .from("estimates")
      .upsert(
        {
          project_id: projectId,
          company_id: companyId,
          status: "processing",
          file_name: fileName,
          positions: [],
          total: null,
          truncated: false,
          model: null,
          input_tokens: null,
          output_tokens: null,
          error: null,
          created_by: userId,
        },
        { onConflict: "project_id,company_id" },
      )
      .select("id")
      .single();
    if (error || !estimate) throw new Error("Projet ou entreprise introuvable.");
    estimateId = estimate.id;

    const { count } = await admin.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", companyId);
    if (!count) throw new Error("Bibliothèque de prix vide : ajoutez d'abord les prix de l'entreprise (fiche de l'entreprise).");

    const { data: blob, error: downloadError } = await storage.download(path);
    if (downloadError || !blob) throw new Error("Fichier introuvable : déposez-le à nouveau.");
    if (blob.size > MAX_ESTIMATE_FILE_BYTES) throw new Error("Le fichier dépasse 20 Mo.");

    // Toutes les feuilles, avec la case du prix de chaque poste et la lecture entière, gardée sur le premier poste (pour
    // remplir ensuite ce bordereau-là, et lui seul, en disant tout ce qui n'est pas rempli).
    const lu = await lireBordereau(new Uint8Array(await blob.arrayBuffer()), fileName);
    const parsed = { positions: lu.positions, skipped: lu.skipped, truncated: lu.lecture.tronque, lecture: lu.lecture };
    if (parsed.positions.length === 0) {
      throw new Error("Aucune position avec une quantité dans ce fichier : vérifiez les colonnes « Désignation » et « Quantité ».");
    }

    if (!process.env.ANTHROPIC_API_KEY) {
      await setError("Clé API Anthropic manquante : le rapprochement avec la bibliothèque est impossible.");
      return { skipped: "Clé API Anthropic manquante.", positions: parsed.positions.length };
    }

    const library = await loadPriceItems(admin, companyId);
    const result = await matchPositions(parsed.positions, library, deadline);
    if (result.failed === result.chunks) throw new Error(result.errors[0] ?? "Échec du rapprochement.");

    const truncated = parsed.truncated || result.timedOut > 0;
    const { error: saveError } = await admin
      .from("estimates")
      .update({
        status: "done",
        positions: result.positions as unknown as NonNullable<Json>,
        total: estimateTotal(result.positions),
        truncated,
        model: result.model ?? ESTIMATE_MODEL,
        input_tokens: result.usage.input,
        output_tokens: result.usage.output,
        error: null,
      })
      .eq("id", estimateId);
    if (saveError) throw new Error("Enregistrement du chiffrage impossible.");

    return {
      positions: result.positions.length,
      matched: result.positions.filter((p) => p.unit_price !== null).length,
      skippedRows: parsed.skipped,
      // Lignes de poste non chiffrées (sans quantité, quantité illisible, masquées…) : gardées avec la lecture, à chiffrer à la main.
      nonLus: parsed.lecture.nonLus.length,
      truncated,
      failedChunks: result.failed,
      libraryTruncated: result.libraryTruncated,
    };
  } catch (e) {
    await setError((e as Error).message);
    throw e;
  } finally {
    await storage.remove([path]);
  }
}
