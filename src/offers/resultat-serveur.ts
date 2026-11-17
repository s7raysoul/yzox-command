import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { ecarterRelancesAValider } from "@/followups/ecarter";
import { nextMilestones } from "./outcomes";

// « Gagnée » / « Perdue » / « Effacer le résultat » sur la page de l'offre (lot 8, point 1), sans Next : l'action serveur
// (_offre/resultat-actions.ts) l'appelle, les tests lui passent un faux client.

type Client = SupabaseClient<Database>;

export type ResultatAEcrire = { outcome: "gagne" | "perdu" | "en_attente"; outcome_amount: number | null; outcome_note: string | null };

export const OFFRE_CHANGEE = "L'offre a changé entre-temps (dépôt annulé ?) : rechargez la page. Rien n'a été noté.";

/**
 * Note le résultat d'une offre déposée (ou partie). Gagnée ou perdue : plus de relance (la date effacée, les relances proposées
 * écartées) ; « Effacer le résultat » ne remet pas d'ancienne date. L'écriture refiltre l'offre (une offre, déposée ou partie,
 * le résultat lu) : une course avec « Annuler le dépôt » n'écrit rien, et rien n'est annoncé.
 */
export async function noterResultatSur(supabase: Client, draftId: string, r: ResultatAEcrire): Promise<{ error?: string; projectId?: string; companyId?: string; entreprise?: string; /** Relances proposées retirées par ce résultat. */ relancesRetirees?: number }> {
  const { data: d } = await supabase
    .from("offer_drafts")
    .select("project_id, company_id, kind, status, depose_le, outcome, replied_at, quoted_at, group_member, companies(name, short_name)")
    .eq("id", draftId)
    .maybeSingle();
  if (!d || d.kind !== "offre") return { error: "Offre introuvable." };
  if (d.group_member) return { error: "Cette offre fait partie d'une lettre commune : notez le résultat sur l'offre de l'entreprise qui l'a signée." };
  if (!d.depose_le && d.status !== "envoye") return { error: "Notez d'abord « Offre déposée » : le résultat vient après." };
  const now = new Date().toISOString();
  const clos = r.outcome === "gagne" || r.outcome === "perdu";
  // outcome_updated_at est la date du gain (statistiques, rail) : un gain réenregistré (montant corrigé) ne la déplace pas.
  const date = d.outcome === r.outcome ? {} : { outcome_updated_at: now };
  const jalons = clos ? nextMilestones(d, r.outcome, now) : {};
  // Ce que « Gagnée » / « Perdue » retire, compté AVANT l'écriture : la base retire les relances proposées dans la même
  // écriture (20261117460000), et « Effacer le résultat » ne les remet pas (la tâche du matin les repropose si elles sont dues).
  const dejaClos = d.outcome === "gagne" || d.outcome === "perdu";
  const { count: proposees } = clos && !dejaClos ? await supabase.from("follow_ups").select("id", { count: "exact", head: true }).eq("draft_id", draftId).eq("status", "a_valider") : { count: 0 };
  const ecriture = supabase
    .from("offer_drafts")
    .update({ ...r, ...date, ...jalons, ...(clos ? { next_action_on: null } : {}) })
    .eq("id", draftId)
    .eq("kind", "offre")
    .or("depose_le.not.is.null,status.eq.envoye");
  const { data: ecrit, error } = await (d.outcome === null ? ecriture.is("outcome", null) : ecriture.eq("outcome", d.outcome)).select("id");
  if (error) return { error: "Enregistrement impossible. Réessayez." };
  if (!ecrit?.length) return { error: OFFRE_CHANGEE };
  if (clos) await ecarterRelancesAValider(supabase, draftId);
  const entreprise = d.companies ? d.companies.short_name?.trim() || d.companies.name : "l'entreprise";
  return { projectId: d.project_id, companyId: d.company_id, entreprise, relancesRetirees: proposees ?? 0 };
}
