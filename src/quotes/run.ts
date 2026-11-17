import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getDocumentProxy } from "unpdf";
import { PRICE_BUCKET, loadPriceItems } from "@/estimates/library";
import type { Database, Json } from "@/lib/database.types";
import { MAX_QUOTE_POSITIONS, quoteTotals, readPositions, remiseDuDevis } from "./positions";
import { QUOTE_MODEL, readPlans, type PlanFile } from "./read";
import { isPlanFolder, listPlans, removePlanFolder } from "./storage";

type Admin = SupabaseClient<Database>;
type FileReport = { name: string; size: number; note?: string };

// La fonction d'arrière-plan Netlify s'arrête à 15 minutes : la lecture est interrompue avant, pour enregistrer l'échec
// et supprimer les plans.
const DEADLINE_MS = 11 * 60_000;
const MAX_PAGES = 100;

/** Type du fichier d'après ses premiers octets (l'extension ne suffit pas). */
function mediaType(data: Uint8Array): PlanFile["mediaType"] | null {
  const ascii = (start: number, end: number) => String.fromCharCode(...data.subarray(start, end));
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  if (data[0] === 0x89 && ascii(1, 4) === "PNG") return "image/png";
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Nombre de pages d'un PDF ; un PDF protégé par un mot de passe ou abîmé est refusé avec un message clair. */
async function pageCount(data: Uint8Array, name: string) {
  try {
    // Copie : pdf.js peut s'approprier le tampon qu'on lui donne.
    const pdf = await getDocumentProxy(new Uint8Array(data));
    const pages = pdf.numPages;
    await pdf.loadingTask.destroy();
    return pages;
  } catch (e) {
    if ((e as Error).name === "PasswordException") throw new Error(`« ${name} » est protégé par un mot de passe : exportez-le sans protection.`);
    throw new Error(`« ${name} » est illisible : exportez-le à nouveau en PDF.`);
  }
}

/**
 * Tâche « quote » : lit les plans déposés et la description des travaux, établit les postes du devis avec l'IA et les
 * chiffre avec la bibliothèque de prix de l'entreprise. Les plans sont toujours supprimés du stockage.
 */
export async function runQuote(
  admin: Admin,
  { quoteId, ajout = false }: { quoteId: string; ajout?: boolean },
  /** La lecture des plans (l'IA) ; les tests en passent une réponse enregistrée, jamais un appel réel. */
  { lire = readPlans }: { lire?: typeof readPlans } = {},
) {
  const deadline = Date.now() + DEADLINE_MS;
  const storage = admin.storage.from(PRICE_BUCKET);
  let folder: string | null = null;

  try {
    const { data: quote } = await admin
      .from("quotes")
      .select(
        "status, description, company_id, plans_folder, version, positions, files, remarks, discount_kind, discount_value, cash_discount_percent, cash_discount_days, companies(name, cfc_codes, activity_description)",
      )
      .eq("id", quoteId)
      .maybeSingle();
    if (!quote?.companies) return { skipped: "Devis introuvable (supprimé entre-temps)." };
    // Dossier revérifié : seul un dossier plans/<entreprise>/<uuid> est lu, puis supprimé avec la clé de service.
    if (quote.plans_folder && isPlanFolder(quote.company_id, quote.plans_folder)) folder = quote.plans_folder;
    if (quote.status !== "processing") return { skipped: "Devis déjà traité." };
    if (!folder) throw new Error("Plans introuvables : déposez-les à nouveau.");

    const library = await loadPriceItems(admin, quote.company_id);
    if (library.length === 0) throw new Error("Bibliothèque de prix vide : ajoutez d'abord les prix de l'entreprise.");

    // Tailles contrôlées avant tout téléchargement : un dépôt hors de l'interface ne peut pas saturer la mémoire.
    const listed = await listPlans(admin, folder);
    if ("error" in listed) throw new Error(listed.error);
    const stored = listed.plans;

    const reports: FileReport[] = [];
    let pages = 0;
    // Un plan à la fois : téléchargé, contrôlé, puis envoyé au service d'IA avant de passer au suivant.
    async function* plans(): AsyncGenerator<PlanFile> {
      const hashes = new Set<string>();
      for (const plan of stored) {
        const { data: blob, error } = await storage.download(plan.path);
        if (error || !blob) throw new Error(`Plan introuvable (« ${plan.name} ») : déposez les plans à nouveau.`);
        const data = new Uint8Array(await blob.arrayBuffer());
        const type = mediaType(data);
        if (!type) throw new Error(`Format non lu : « ${plan.name} ». Plans acceptés : PDF, JPEG, PNG ou WebP.`);
        const hash = createHash("sha256").update(data).digest("hex");
        if (hashes.has(hash)) {
          reports.push({ name: plan.name, size: data.length, note: "Même fichier déposé deux fois : lu une seule fois." });
          continue;
        }
        hashes.add(hash);
        if (type === "application/pdf") {
          pages += await pageCount(data, plan.name);
          if (pages > MAX_PAGES) throw new Error(`Plus de ${MAX_PAGES} pages de plans : déposez seulement les plans utiles aux travaux.`);
        }
        reports.push({ name: plan.name, size: data.length });
        yield { name: plan.name, mediaType: type, data };
      }
    }

    const result = await lire({ plans: plans(), library, company: quote.companies, description: quote.description, deadline });
    // Plans joints à un devis existant : ses postes restent, ceux des nouveaux plans s'ajoutent après eux ; nouvelle version
    // (ce que voit le client change), plans lus et hypothèses ajoutés aux précédents.
    const avant = ajout ? readPositions(quote.positions) : [];
    const positions = [...avant, ...result.positions].slice(0, MAX_QUOTE_POSITIONS);
    const totals = quoteTotals(positions, new Set(), remiseDuDevis(quote));
    const fichiers = [...(ajout && Array.isArray(quote.files) ? (quote.files as unknown as FileReport[]) : []), ...reports];
    const remarques = ajout ? [quote.remarks, result.remarks].filter(Boolean).join("\n\n") || null : result.remarks;
    // Mise à jour conditionnelle : rien n'est écrit si le devis a été supprimé ou modifié entre-temps.
    const { data: saved, error: saveError } = await admin
      .from("quotes")
      .update({
        status: "done",
        positions: positions as unknown as NonNullable<Json>,
        remarks: remarques,
        total: totals.net,
        // Toute fin de lecture change la version (première lecture comprise) : un écran ouvert pendant la lecture tient
        // l'ancienne version, son enregistrement est refusé (conflit) au lieu d'écraser les postes trouvés par l'IA.
        version: quote.version + 1,
        files: fichiers as unknown as NonNullable<Json>,
        model: result.model ?? QUOTE_MODEL,
        input_tokens: result.usage.input,
        output_tokens: result.usage.output,
        error: null,
      })
      .eq("id", quoteId)
      .eq("status", "processing")
      // Seulement pour les plans que cette tâche a lus : une lecture arrêtée puis relancée sur d'autres plans n'est jamais
      // remplie par l'ancienne tâche (« Arrêter la lecture », lecture-plans.ts).
      .eq("plans_folder", folder)
      .select("id");
    if (saveError) throw new Error("Enregistrement du devis impossible.");
    if (!saved?.length) return { skipped: "Devis supprimé pendant la lecture." };

    return { positions: result.positions.length, missing: totals.missing, plans: result.plans, libraryTruncated: result.libraryTruncated };
  } catch (e) {
    // Plans joints à un devis existant : le devis reste comme il était (prêt), avec l'erreur de la lecture ; jamais perdu.
    const echec = admin
      .from("quotes")
      .update(ajout ? { status: "done", error: (e as Error).message } : { status: "error", error: (e as Error).message })
      .eq("id", quoteId)
      .eq("status", "processing");
    // Même garde : l'échec d'une ancienne tâche ne touche pas une lecture relancée sur d'autres plans.
    await (folder ? echec.eq("plans_folder", folder) : echec);
    throw e;
  } finally {
    if (folder) {
      await removePlanFolder(admin, folder);
      await admin.from("quotes").update({ plans_folder: null }).eq("id", quoteId).eq("plans_folder", folder);
    }
  }
}
