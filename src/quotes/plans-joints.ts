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


// ——— « Partir des plans » : un devis né « lecture en cours », pendant la préparation de ses plans ———
// Le devis naît avec le statut de la lecture (processing), son dossier et une description vide : la page est verrouillée et
// suit la lecture, les listes le disent « lecture en cours », rien ne peut s'y taper. La description vide est la marque de
// la préparation : toute lecture lancée en a une (les travaux à chiffrer, exigés). Ensuite, une seule de ces deux issues :
//   - lancerLaLectureDuDevisNe : la description posée (la marque tombe) et la tâche lancée, une seule fois ;
//   - echouerLaPreparation : le devis passe en échec (« La préparation des plans a échoué »), avec ses deux issues.
// « Arrêter la lecture » pendant la préparation remet le devis prêt (arreterLecture) : la marque n'y est plus avec le même
// statut, aucune des deux issues ne s'écrit, rien n'est lancé.

/** La lecture a été arrêtée (ou le devis supprimé) pendant la préparation : rien n'est lu. */
export const PREPARATION_ARRETEE = "La lecture a été arrêtée pendant la préparation des plans : rien n'est lu.";

/** Le devis est-il encore « en préparation » (né pour ces plans, aucune lecture lancée) ? */
export function enPreparation(q: { status: string; description: string | null }): boolean {
  return q.status === "processing" && (q.description ?? "").trim() === "";
}

/**
 * Lance la lecture d'un devis né en préparation : seulement s'il l'est encore, pour ce dossier (une seule écriture
 * conditionnelle : un second lancement, un arrêt ou une suppression entre-temps, et rien ne part). Un lancement refusé par
 * la tâche passe le devis en échec de préparation.
 */
export async function lancerLaLectureDuDevisNe(
  admin: Client,
  quoteId: string,
  folder: string,
  description: string,
  lancer: Lancer,
): Promise<{ error?: string; arretee?: boolean }> {
  const texte = description.trim();
  if (!UUID_RE.test(quoteId) || !texte) return { error: "Décrivez les travaux à chiffrer sur ces plans : l'IA ne chiffre que ce qui est décrit." };
  const { data: q } = await admin.from("quotes").select("company_id, status, plans_folder, description").eq("id", quoteId).maybeSingle();
  if (!q || !enPreparation(q) || q.plans_folder !== folder) return { error: PREPARATION_ARRETEE, arretee: true };
  if (!isPlanFolder(q.company_id, folder)) return echouerLaPreparation(admin, quoteId, folder, "Plans invalides : déposez-les à nouveau.");
  const plans = await listPlans(admin, folder);
  if ("error" in plans) return echouerLaPreparation(admin, quoteId, folder, plans.error);
  if (plans.plans.length === 0) return echouerLaPreparation(admin, quoteId, folder, "Aucun plan à lire : déposez-les à nouveau.");
  const { data: pose, error } = await admin
    .from("quotes")
    .update({ description: texte, error: null })
    .eq("id", quoteId)
    .eq("status", "processing")
    .eq("plans_folder", folder)
    .eq("description", "")
    .select("id");
  if (error) return echouerLaPreparation(admin, quoteId, folder, "Enregistrement impossible : réessayez.");
  if (!pose?.length) return { error: PREPARATION_ARRETEE, arretee: true };
  const lance = await lancer(quoteId);
  if (lance.error) {
    // Rien n'est parti : la préparation a échoué (la marque revient, pour que la page dise « préparation »).
    await admin.from("quotes").update({ description: "" }).eq("id", quoteId).eq("status", "processing").eq("plans_folder", folder);
    return echouerLaPreparation(admin, quoteId, folder, lance.error);
  }
  return {};
}

/**
 * La préparation a échoué : le devis (jamais lu, vide) passe en échec avec la raison, son dossier libéré ; la page dit « La
 * préparation des plans a échoué », avec « Joindre les plans à nouveau » et « Taper mes postes ». Seulement s'il est encore en
 * préparation pour ce dossier. Les plans sont retirés par l'appelant.
 */
export async function echouerLaPreparation(admin: Client, quoteId: string, folder: string, raison: string): Promise<{ error: string }> {
  const { error } = await admin
    .from("quotes")
    .update({ status: "error", error: raison, plans_folder: null })
    .eq("id", quoteId)
    .eq("status", "processing")
    .eq("plans_folder", folder)
    .eq("description", "");
  if (error) console.error(`Devis ${quoteId} : échec de la préparation des plans non noté`, error.message);
  return { error: raison };
}

/** Le devis est-il encore en préparation pour ce dossier (ni arrêté, ni supprimé, ni lancé) ? Une lecture impossible : non. */
export async function encoreEnPreparation(admin: Client, quoteId: string, folder: string): Promise<boolean> {
  const { data: q, error } = await admin.from("quotes").select("status, plans_folder, description").eq("id", quoteId).maybeSingle();
  return !error && !!q && enPreparation(q) && q.plans_folder === folder;
}

/**
 * Arrête un devis né en préparation quand le premier devis du même dépôt a été arrêté : comme « Arrêter la lecture », il
 * redevient prêt, vide, son dossier libéré ; seulement s'il est encore en préparation pour ce dossier. Ses plans sont retirés
 * par l'appelant.
 */
export async function arreterLaPreparation(admin: Client, quoteId: string, folder: string): Promise<void> {
  const { error } = await admin
    .from("quotes")
    .update({ status: "done", plans_folder: null, error: null })
    .eq("id", quoteId)
    .eq("status", "processing")
    .eq("plans_folder", folder)
    .eq("description", "");
  if (error) console.error(`Devis ${quoteId} : arrêt de la préparation non écrit`, error.message);
}
