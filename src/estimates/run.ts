import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { supprimerDuStockage } from "@/lib/stockage";
import { PRICE_BUCKET, loadPriceItems } from "./library";
import { ESTIMATE_MODEL, matchPositions } from "./match";
import { lireBordereau } from "./lecture";
import { estimateTotal, lineTotal, type EstimatePosition } from "./positions";
import { clePoste } from "./saisie";
import { normalizeUnit } from "./numbers";
import { reserverChiffrage, type Reservation } from "./reservation";
import { SERIES_BUCKET, garderLeDepot } from "./series";
import { IA_PAS_BRANCHEE } from "@/lib/ia";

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
 * M4 : les prix saisis à la main avant un nouveau chiffrage, repris sur le même poste (même clé feuille-ligne, même numéro,
 * même désignation, même unité normalisée), marqués « repris » ; les autres sont à revoir (le poste a changé ou n'existe plus).
 * Module pur.
 */
export function reprendreLesPrixSaisis(avant: readonly EstimatePosition[], apres: EstimatePosition[]): { positions: EstimatePosition[]; repris: number; aRevoir: number } {
  const saisis = new Map(avant.filter((p) => p.edited).map((p) => [clePoste(p), p]));
  let repris = 0;
  // Le même poste : même feuille et ligne, même numéro, même désignation et même unité (un prix au m2 n'est pas un prix au m3).
  const meme = (a: EstimatePosition, p: EstimatePosition) =>
    a.designation === p.designation && (a.position ?? null) === (p.position ?? null) && normalizeUnit(a.unit) !== null && normalizeUnit(a.unit) === normalizeUnit(p.unit);
  const positions = apres.map((p) => {
    const a = saisis.get(clePoste(p));
    if (!a || !meme(a, p)) return p;
    saisis.delete(clePoste(p));
    repris++;
    // Marqué : le compte rendu le met dans « à vérifier » (« Repris d'un chiffrage précédent »).
    // Une autre quantité que celle du chiffrage précédent : dite dans « à vérifier » (« quantité : 1 → 2 »).
    return {
      ...p,
      unit_price: a.unit_price,
      total: lineTotal(p.quantity, a.unit_price),
      edited: true,
      prix_repris: true,
      ...(a.quantity !== p.quantity ? { quantite_avant: a.quantity } : {}),
    };
  });
  return { positions, repris, aRevoir: saisis.size };
}

/**
 * Tâche « estimate » : lit la série de prix, rapproche ses positions de la bibliothèque de prix de l'entreprise avec l'IA, puis
 * enregistre le chiffrage (un par projet et entreprise) avec sa lecture (estimates.lecture), l'empreinte du fichier, sa série et
 * sa source. Un seul chiffrage à la fois : la tâche travaille sur sa réservation (reserveLe, posée avant son départ ; sans elle,
 * elle la pose), et rien d'autre. L'ancien chiffrage reste entier jusqu'à la fin réussie : ses postes ne sont remplacés qu'à la
 * dernière écriture, et un échec ne change que l'état et son message. La série vient du dossier (serieId) ou d'un dépôt à part
 * (path : gardée elle aussi dans dossier_series, puis le dépôt est retiré) ; elle n'est jamais supprimée par le chiffrage. Jamais
 * sur une offre déposée. Les prix saisis à la main avant sont repris sur les mêmes postes (même unité), signalés à vérifier.
 */
export async function runEstimate(
  admin: Admin,
  { projectId, companyId, path, serieId, reserveLe }: { projectId: string; companyId: string; path?: string; serieId?: string; reserveLe?: string },
  userId: string | null,
  { rapprocher = matchPositions }: { rapprocher?: typeof matchPositions } = {},
) {
  const deadline = Date.now() + 11 * 60_000;
  const retirerLeDepot = async () => {
    if (path) await supprimerDuStockage(admin.storage.from(PRICE_BUCKET), [path], "chiffrage : dépôt retiré");
  };

  // La réservation : celle posée avant le départ de la tâche, ou la nôtre. Un autre chiffrage en cours : rien n'est touché.
  let reservation: Reservation;
  if (reserveLe) {
    const { data: e } = await admin.from("estimates").select("id, status, reserve_le").eq("project_id", projectId).eq("company_id", companyId).maybeSingle();
    if (!e || e.status !== "processing" || e.reserve_le !== reserveLe) {
      await retirerLeDepot();
      return { skipped: "Ce chiffrage a été remplacé par un autre : rien n'est changé." };
    }
    reservation = { estimateId: e.id, reserveLe, avant: null };
  } else {
    const r = await reserverChiffrage(admin, projectId, companyId);
    if ("error" in r) {
      await retirerLeDepot();
      return { skipped: r.error };
    }
    reservation = r;
  }
  const estimateId = reservation.estimateId;
  // L'échec ne change que l'état et son message, et seulement sur notre réservation. Un chiffrage précédent terminé (des postes)
  // reste utilisable : « terminé », la raison seule du dernier échec gardée à part dans error (S4 ; la base et l'écran ajoutent
  // « Le dernier chiffrage a échoué : ») ; sans chiffrage précédent : « erreur ».
  const setError = async (message: string) => {
    const { data: e } = await admin.from("estimates").select("positions").eq("id", estimateId).maybeSingle();
    const precedent = Array.isArray(e?.positions) && e.positions.length > 0;
    await admin
      .from("estimates")
      .update({ status: precedent ? "done" : "error", error: message })
      .eq("id", estimateId)
      .eq("reserve_le", reservation.reserveLe);
  };

  try {
    if (await offreDeposee(admin, projectId, companyId)) throw new Error(OFFRE_DEPOSEE_CHIFFRAGE);

    // La série : celle du dossier, ou le dépôt à part, gardé d'abord dans dossier_series (le geste du patron suffit).
    let serie: { id: string; path: string; name: string; lisible: boolean; raison: string | null } | null = null;
    let source: "dossier" | "depot" = "dossier";
    if (serieId) {
      const { data } = await admin.from("dossier_series").select("id, path, name, project_id, lisible, raison").eq("id", serieId).maybeSingle();
      if (!data || data.project_id !== projectId) throw new Error("Série de prix introuvable : déposez-la à nouveau.");
      serie = data;
    } else if (path) {
      source = "depot";
      const { data: blob, error } = await admin.storage.from(PRICE_BUCKET).download(path);
      if (error || !blob) throw new Error("Fichier introuvable : déposez-le à nouveau.");
      if (blob.size > MAX_ESTIMATE_FILE_BYTES) throw new Error("Le fichier dépasse 20 Mo.");
      const name = path.split("/").pop() ?? "serie-de-prix";
      const gardee = await garderLeDepot(admin, projectId, { name, data: new Uint8Array(await blob.arrayBuffer()) }, userId);
      const { data } = await admin.from("dossier_series").select("id, path, name, lisible, raison").eq("id", gardee.id).maybeSingle();
      if (!data) throw new Error("Série de prix introuvable : déposez-la à nouveau.");
      serie = data;
    }
    if (!serie) throw new Error("Aucune série de prix à chiffrer.");
    if (!serie.lisible) throw new Error(serie.raison ?? "Cette série de prix ne se lit pas.");
    const fileName = serie.name.split("/").pop() ?? "serie-de-prix";

    // Une entreprise sans liste de prix (tour 13, 1) : le fichier est lu quand même (les postes, les colonnes), sans aucun appel à
    // l'IA ; tous les postes sortent sans prix, que le patron tape lui-même dans l'offre. price_items n'est jamais écrit.
    const { count, error: erreurListe } = await admin.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", companyId);
    if (erreurListe) throw new Error("Lecture de la liste de prix impossible : réessayez.");
    const sansListe = !count;

    const { data: blob, error: downloadError } = await admin.storage.from(SERIES_BUCKET).download(serie.path);
    if (downloadError || !blob) throw new Error("Série de prix introuvable : déposez-la à nouveau.");
    if (blob.size > MAX_ESTIMATE_FILE_BYTES) throw new Error("Le fichier dépasse 20 Mo.");

    // Toutes les feuilles, avec la case du prix de chaque poste ; la lecture entière va dans sa colonne.
    const lu = await lireBordereau(new Uint8Array(await blob.arrayBuffer()), fileName);
    if (lu.positions.length === 0) {
      throw new Error("Aucune position avec une quantité dans ce fichier : vérifiez les colonnes « Désignation » et « Quantité ».");
    }

    if (!sansListe && !process.env.ANTHROPIC_API_KEY && rapprocher === matchPositions) {
      await setError(`${IA_PAS_BRANCHEE} Sans elle, le rapprochement avec la bibliothèque est impossible.`);
      return { skipped: IA_PAS_BRANCHEE, positions: lu.positions.length };
    }

    const result: Awaited<ReturnType<typeof matchPositions>> = sansListe
      ? {
          // Tous sans prix, sans rapprochement : aucun appel à l'IA.
          positions: lu.positions.map((p) => ({ ...p, unit_price: null, total: null, confidence: null, matched_item_id: null, item_label: null })),
          usage: { input: 0, output: 0 },
          model: null as unknown as string,
          errors: [],
          chunks: 0,
          failed: 0,
          timedOut: 0,
          libraryTruncated: false,
        }
      : await rapprocher(lu.positions, await loadPriceItems(admin, companyId), deadline);
    if (!sansListe && result.failed === result.chunks) throw new Error(result.errors[0] ?? "Échec du rapprochement.");
    // Les prix saisis à la main du chiffrage d'avant, encore entier : repris sur les mêmes postes.
    const { data: avant } = await admin.from("estimates").select("positions").eq("id", estimateId).maybeSingle();
    const reprise = reprendreLesPrixSaisis(((avant?.positions ?? []) as unknown as EstimatePosition[]) ?? [], result.positions);

    const truncated = lu.lecture.tronque || result.timedOut > 0;
    // La seule écriture qui remplace les postes : seulement sur notre réservation.
    const { data: ecrit, error: saveError } = await admin
      .from("estimates")
      .update({
        status: "done",
        positions: reprise.positions as unknown as NonNullable<Json>,
        total: estimateTotal(reprise.positions),
        truncated,
        model: sansListe ? null : (result.model ?? ESTIMATE_MODEL),
        input_tokens: result.usage.input,
        output_tokens: result.usage.output,
        error: null,
        file_name: fileName,
        serie_id: serie.id,
        source,
        lecture: lu.lecture as unknown as Json,
        source_empreinte: lu.lecture.fichier.empreinte,
        created_by: userId,
      })
      .eq("id", estimateId)
      .eq("reserve_le", reservation.reserveLe)
      .select("id");
    if (saveError) throw new Error(saveError.code === "55000" ? OFFRE_DEPOSEE_CHIFFRAGE : "Enregistrement du chiffrage impossible.");
    if (!ecrit?.length) return { skipped: "Ce chiffrage a été remplacé par un autre : rien n'est changé." };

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
      // Aucune liste de prix : tous les postes sans prix, aucun appel à l'IA.
      ...(sansListe ? { sansListeDePrix: true } : {}),
    };
  } catch (e) {
    await setError((e as Error).message);
    throw e;
  } finally {
    await retirerLeDepot();
  }
}
