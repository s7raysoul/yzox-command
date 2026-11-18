import Anthropic from "@anthropic-ai/sdk";
import type { Json } from "@/lib/database.types";
import { supprimerDuStockage } from "@/lib/stockage";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import { DOSSIER_MODEL, extractDossier } from "./extract";
import { prepareDocuments } from "./files";
import { keepDossierPlans } from "./plans";
import { chiffrerLesOffres, garderSeries } from "@/estimates/series";
import { pourLeJournal } from "@/lib/journal";

export const DOSSIER_BUCKET = "dossiers";
export const MAX_DOSSIER_FILES = 100;

/**
 * Fichier déposé par le navigateur pour ce projet : <projet>/<uuid>/<nom>. Tout autre chemin (plans gardés sous
 * dossier-plans/, dossier d'un autre projet) n'est jamais lu ni supprimé par le serveur.
 */
export function isDossierUpload(projectId: string, path: string) {
  const [folder, unique, name, ...rest] = String(path ?? "").split("/");
  return (
    UUID_RE.test(projectId) &&
    folder === projectId &&
    UUID_RE.test(unique ?? "") &&
    /^[\w.-]+$/.test(name ?? "") &&
    name !== "." &&
    name !== ".." &&
    rest.length === 0
  );
}

/**
 * Lit un dossier déposé dans le stockage, établit la fiche avec l'IA, puis supprime les fichiers : seuls la fiche, la liste
 * des fichiers lus et une copie des PDF et images (plans pour les devis, gardés 120 jours) sont conservés.
 */
export async function processDossier(
  projectId: string,
  paths: string[],
  userId: string | null,
  /** Lance le chiffrage d'une offre (startJob « estimate ») ; absent : rien n'est lancé. */
  { chiffrer }: { chiffrer?: (payload: { projectId: string; companyId: string; serieId: string }) => Promise<unknown> } = {},
) {
  const supabase = createAdminClient();
  const storage = supabase.storage.from(DOSSIER_BUCKET);
  // Contrôle refait ici : la suppression finale utilise la clé de service.
  const removable = paths.filter((p) => isDossierUpload(projectId, p));

  try {
    if (removable.length !== paths.length) throw new Error("Fichiers invalides.");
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
    const { documents, reports, plans, series } = await prepareDocuments(uploads);
    // Copiés avant la suppression des fichiers déposés, même si le dossier se révèle illisible pour l'IA.
    await keepDossierPlans(supabase, projectId, plans).catch((e) => console.error("Plans du dossier non gardés :", pourLeJournal(e)));
    // Les séries de prix du dossier, gardées pour le chiffrage et le bordereau (une fois par empreinte).
    const gardees = await garderSeries(supabase, projectId, series, userId).catch((e) => (console.error("Séries de prix non gardées :", (e as Error).message), []));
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
      // Le chiffrage tout seul : une fois par série et par entreprise dont l'offre est en préparation (jamais déposée).
      const chiffrages = chiffrer
        ? await chiffrerLesOffres(supabase, projectId, chiffrer).catch((e) => (console.error("Chiffrage non lancé :", (e as Error).message), { lances: 0, aLaMain: [] as string[], echecs: 0 }))
        : { lances: 0, aLaMain: [] as string[], echecs: 0 };
      return {
        files: reports.length,
        read: documents.length,
        series: gardees.length,
        ...(gardees.length === 0 ? { sansSerie: "Le dossier ne contient pas de série de prix." } : {}),
        chiffrages: chiffrages.lances,
        // Au-delà de cinq chiffrages lancés tout seuls : l'écran propose « Chiffrer pour <entreprise> ».
        aChiffrerALaMain: chiffrages.aLaMain,
      };
    } catch (e) {
      const message =
        e instanceof Anthropic.APIError ? `Erreur du service d'IA (${e.status ?? "réseau"}) : réessayez.` : (e as Error).message;
      await supabase.from("tender_dossiers").update({ status: "error", error: message }).eq("project_id", projectId);
      throw new Error(message);
    }
  } finally {
    if (removable.length > 0) await supprimerDuStockage(storage, removable, "dossier : fichiers déposés retirés");
  }
}
