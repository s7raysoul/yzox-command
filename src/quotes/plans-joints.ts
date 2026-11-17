import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { UUID_RE } from "@/lib/validation";
import { avertissementCorrection } from "./corriger-envoye";
import { DEVIS_SIGNE, estSigne } from "./garde-envoi";
import { ENVOI_A_CONFIRMER } from "./postes";
import { isPlanFolder, listPlans } from "./storage";

// Joindre des plans à un devis existant et lancer leur lecture (troisième vague) : les postes déjà là restent, ceux lus sur
// les nouveaux plans s'ajoutent (runQuote, mode « ajout »). Les plans sont déposés par le navigateur dans
// plans/<entreprise>/<uuid> (comme le nouveau devis), puis lus et supprimés par la tâche de fond. Le lancement de la tâche
// (qui appelle l'IA) est passé par l'appelant : jamais dans les tests.

type Client = SupabaseClient<Database>;
export type Lancer = (quoteId: string) => Promise<{ error?: string }>;

/** Les mêmes plans déjà pris par la lecture d'un autre devis : rien n'est relu. */
export const PLANS_DEJA_LUS = "Ces plans sont déjà en cours de lecture pour un autre devis : rien n'est relu.";

/** Le refus de l'index unique des plans (23505 sur quotes_plans_folder_key) : un autre devis a pris ce dossier entre-temps. */
export function dossierDejaPris(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === "23505" && (error.message ?? "").includes("quotes_plans_folder_key");
}

export async function joindrePlans(
  supabase: Client,
  admin: Client,
  quoteId: string,
  input: { version: unknown; folder: unknown; description?: unknown; confirmeCorrection?: unknown },
  lancer: Lancer,
): Promise<{ error: string; aConfirmer?: boolean } | { companyId: string }> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data: q } = await supabase
    .from("quotes")
    .select("company_id, status, version, description, accepted_at, signed_on_paper_on, sent_at, sent_version, sent_channel")
    .eq("id", quoteId)
    .maybeSingle();
  if (!q) return { error: "Devis introuvable." };
  if (q.status === "processing") return { error: "Une lecture de plans est déjà en cours pour ce devis." };
  if (q.status !== "done") return { error: "Le devis n'est pas prêt." };
  if (estSigne(q)) return { error: DEVIS_SIGNE };
  if (q.version !== input.version) return { error: "Le devis a été modifié entre-temps : rechargez la page." };
  const { data: reservation } = await supabase.from("quote_send_reservations").select("quote_id").eq("quote_id", quoteId).maybeSingle();
  if (reservation) return { error: ENVOI_A_CONFIRMER };
  const avertissement = avertissementCorrection(q);
  if (avertissement && input.confirmeCorrection !== true) return { error: avertissement, aConfirmer: true };
  const folder = String(input.folder ?? "");
  // Chemin vérifié avant tout : seul un dossier plans/<entreprise du devis>/<uuid> est lu, puis supprimé.
  if (!isPlanFolder(q.company_id, folder)) return { error: "Plans invalides : déposez-les à nouveau." };
  const description = (typeof input.description === "string" ? input.description.trim() : "") || q.description.trim();
  if (!description) return { error: "Décrivez les travaux à chiffrer sur ces plans : l'IA ne chiffre que ce qui est décrit." };
  if (description.length > 10_000) return { error: "La description est trop longue (10 000 caractères au maximum)." };
  const plans = await listPlans(admin, folder);
  if ("error" in plans) return { error: plans.error };
  if (plans.plans.length === 0) return { error: "Ajoutez au moins un plan." };
  // Jamais deux lectures pour les mêmes plans (double appui, deux devis créés à la fois) : un dossier déjà pris par un autre
  // devis est refusé. La base le garantit tout à fait (index unique quotes_plans_folder_key, 20261117430000) : la lecture
  // ci-dessous dit le refus tôt, l'index ferme la fenêtre entre elle et l'écriture.
  const { data: pris } = await admin.from("quotes").select("id").eq("plans_folder", folder).neq("id", quoteId).limit(1);
  if (pris?.length) return { error: PLANS_DEJA_LUS };

  // Clé de service : l'équipe n'écrit ni le statut ni le dossier des plans. Seulement le devis tel qu'il a été lu.
  const { data: pose, error } = await admin
    .from("quotes")
    .update({ status: "processing", plans_folder: folder, description, error: null })
    .eq("id", quoteId)
    .eq("status", "done")
    .eq("version", q.version)
    .is("accepted_at", null)
    .select("id");
  if (dossierDejaPris(error)) return { error: PLANS_DEJA_LUS };
  if (error || !pose?.length) return { error: "Le devis a été modifié entre-temps : rechargez la page." };
  const lance = await lancer(quoteId);
  if (lance.error) {
    // Rien n'est parti : le devis redevient prêt, comme avant (les plans déposés seront effacés par le rattrapage du jour).
    await admin.from("quotes").update({ status: "done", plans_folder: null, error: lance.error }).eq("id", quoteId).eq("status", "processing");
    return { error: lance.error };
  }
  return { companyId: q.company_id };
}

