import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { PRICE_BUCKET, loadPriceItems } from "./library";
import { ESTIMATE_MODEL, matchPositions } from "./match";
import { lireBordereau } from "./lecture";
import { estimateTotal, lineTotal, type EstimatePosition } from "./positions";
import { clePoste } from "./saisie";
import { SERIES_BUCKET, garderSeries } from "./series";

type Admin = SupabaseClient<Database>;

export const MAX_ESTIMATE_FILE_BYTES = 20 * 1024 * 1024;

/** Une offre déposée : son chiffrage ne se modifie plus (ni prix, ni relance du chiffrage). */
export const OFFRE_DEPOSEE_CHIFFRAGE = "L'offre est déposée : son chiffrage ne se modifie plus.";

/** L'offre de cette entreprise sur ce chantier est-elle déposée ? Une lecture manquée : on le croit (rien n'est touché). */
export async function offreDeposee(client: Admin, projectId: string, companyId: string): Promise<boolean> {
  const { data, error } = await client.from("offer_drafts").select("depose_le").eq("project_id", projectId).eq("company_id", companyId).eq("kind", "offre").maybeSingle();
  if (error) return true;
  return Boolean(data?.depose_le);
}

/**
 * M4 : les prix saisis à la main avant un nouveau chiffrage, repris sur le même poste (même clé feuille-ligne et même
 * désignation) ; les autres sont à revoir (le poste a changé ou n'existe plus). Module pur.
 */
export function reprendreLesPrixSaisis(avant: readonly EstimatePosition[], apres: EstimatePosition[]): { positions: EstimatePosition[]; repris: number; aRevoir: number } {
  const saisis = new Map(avant.filter((p) => p.edited).map((p) => [clePoste(p), p]));
  let repris = 0;
  const positions = apres.map((p) => {
    const a = saisis.get(clePoste(p));
    if (!a || a.designation !== p.designation) return p;
    saisis.delete(clePoste(p));
    repris++;
    return { ...p, unit_price: a.unit_price, total: lineTotal(p.quantity, a.unit_price), edited: true };
  });
  return { positions, repris, aRevoir: saisis.size };
}

/**
 * Tâche « estimate » : lit la série de prix, rapproche ses positions de la bibliothèque de prix de l'entreprise avec l'IA, puis
 * enregistre le chiffrage (un par projet et entreprise) avec sa lecture (estimates.lecture), l'empreinte du fichier, sa série et
 * sa source. La série vient du dossier (serieId, gardée dans dossier_series) ou d'un dépôt à part (path : gardée elle aussi
 * dans dossier_series, puis le dépôt est retiré). La série gardée n'est jamais supprimée par le chiffrage. Jamais sur une offre
 * déposée. Les prix saisis à la main avant sont repris sur les mêmes postes (« N prix repris, M à revoir »).
 */
export async function runEstimate(
  admin: Admin,
  { projectId, companyId, path, serieId }: { projectId: string; companyId: string; path?: string; serieId?: string },
  userId: string | null,
  { rapprocher = matchPositions }: { rapprocher?: typeof matchPositions } = {},
) {
  const deadline = Date.now() + 11 * 60_000;
  let estimateId: string | null = null;
  const setError = async (message: string) => {
    if (estimateId) await admin.from("estimates").update({ status: "error", error: message }).eq("id", estimateId);
  };
  const retirerLeDepot = async () => {
    if (path) await admin.storage.from(PRICE_BUCKET).remove([path]);
  };

  try {
    if (await offreDeposee(admin, projectId, companyId)) throw new Error(OFFRE_DEPOSEE_CHIFFRAGE);

    // La série : celle du dossier, ou le dépôt à part, gardé d'abord dans dossier_series.
    let serie: { id: string; path: string; name: string } | null = null;
    let source: "dossier" | "depot" = "dossier";
    if (serieId) {
      const { data } = await admin.from("dossier_series").select("id, path, name, project_id").eq("id", serieId).maybeSingle();
      if (!data || data.project_id !== projectId) throw new Error("Série de prix introuvable : déposez-la à nouveau.");
      serie = data;
    } else if (path) {
      source = "depot";
      const { data: blob, error } = await admin.storage.from(PRICE_BUCKET).download(path);
      if (error || !blob) throw new Error("Fichier introuvable : déposez-le à nouveau.");
      if (blob.size > MAX_ESTIMATE_FILE_BYTES) throw new Error("Le fichier dépasse 20 Mo.");
      const name = path.split("/").pop() ?? "serie-de-prix";
      const [gardee] = await garderSeries(admin, projectId, [{ name, data: new Uint8Array(await blob.arrayBuffer()) }], userId);
      if (!gardee) throw new Error("Ce fichier ne se lit pas comme une série de prix : vérifiez les colonnes « Désignation » et « Quantité ».");
      const { data } = await admin.from("dossier_series").select("id, path, name").eq("id", gardee.id).maybeSingle();
      if (!data) throw new Error("Série de prix introuvable : déposez-la à nouveau.");
      serie = data;
    }
    if (!serie) throw new Error("Aucune série de prix à chiffrer.");
    const fileName = serie.name.split("/").pop() ?? "serie-de-prix";

    // Les prix saisis à la main du chiffrage d'avant (repris ensuite sur les mêmes postes).
    const { data: avant } = await admin.from("estimates").select("positions").eq("project_id", projectId).eq("company_id", companyId).maybeSingle();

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
          serie_id: serie.id,
          source,
          source_empreinte: null,
          lecture: null,
        },
        { onConflict: "project_id,company_id" },
      )
      .select("id")
      .single();
    if (error || !estimate) throw new Error(error?.code === "55000" ? OFFRE_DEPOSEE_CHIFFRAGE : "Projet ou entreprise introuvable.");
    estimateId = estimate.id;

    const { count } = await admin.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", companyId);
    if (!count) throw new Error("Bibliothèque de prix vide : ajoutez d'abord les prix de l'entreprise (fiche de l'entreprise).");

    const { data: blob, error: downloadError } = await admin.storage.from(SERIES_BUCKET).download(serie.path);
    if (downloadError || !blob) throw new Error("Série de prix introuvable : déposez-la à nouveau.");
    if (blob.size > MAX_ESTIMATE_FILE_BYTES) throw new Error("Le fichier dépasse 20 Mo.");

    // Toutes les feuilles, avec la case du prix de chaque poste ; la lecture entière va dans sa colonne.
    const lu = await lireBordereau(new Uint8Array(await blob.arrayBuffer()), fileName);
    if (lu.positions.length === 0) {
      throw new Error("Aucune position avec une quantité dans ce fichier : vérifiez les colonnes « Désignation » et « Quantité ».");
    }

    if (!process.env.ANTHROPIC_API_KEY && rapprocher === matchPositions) {
      await setError("Clé API Anthropic manquante : le rapprochement avec la bibliothèque est impossible.");
      return { skipped: "Clé API Anthropic manquante.", positions: lu.positions.length };
    }

    const library = await loadPriceItems(admin, companyId);
    const result = await rapprocher(lu.positions, library, deadline);
    if (result.failed === result.chunks) throw new Error(result.errors[0] ?? "Échec du rapprochement.");
    const reprise = reprendreLesPrixSaisis(((avant?.positions ?? []) as unknown as EstimatePosition[]) ?? [], result.positions);

    const truncated = lu.lecture.tronque || result.timedOut > 0;
    const { error: saveError } = await admin
      .from("estimates")
      .update({
        status: "done",
        positions: reprise.positions as unknown as NonNullable<Json>,
        total: estimateTotal(reprise.positions),
        truncated,
        model: result.model ?? ESTIMATE_MODEL,
        input_tokens: result.usage.input,
        output_tokens: result.usage.output,
        error: null,
        lecture: lu.lecture as unknown as Json,
        source_empreinte: lu.lecture.fichier.empreinte,
      })
      .eq("id", estimateId);
    if (saveError) throw new Error(saveError.code === "55000" ? OFFRE_DEPOSEE_CHIFFRAGE : "Enregistrement du chiffrage impossible.");

    return {
      positions: reprise.positions.length,
      matched: reprise.positions.filter((p) => p.unit_price !== null).length,
      skippedRows: lu.skipped,
      // Lignes de poste non chiffrées (sans quantité, quantité illisible, masquées…) : gardées avec la lecture, à chiffrer à la main.
      nonLus: lu.lecture.nonLus.length,
      truncated,
      failedChunks: result.failed,
      libraryTruncated: result.libraryTruncated,
      // Les prix saisis à la main avant : repris sur les mêmes postes, ou à revoir.
      reprisALaMain: reprise.repris,
      aRevoir: reprise.aRevoir,
    };
  } catch (e) {
    await setError((e as Error).message);
    throw e;
  } finally {
    await retirerLeDepot();
  }
}
