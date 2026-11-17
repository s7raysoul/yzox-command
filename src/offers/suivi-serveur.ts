import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { ecarterRelancesAValider } from "@/followups/ecarter";
import { dateDeRelanceAEcrire } from "@/followups/send";
import { nextMilestones } from "./outcomes";

// Le suivi d'un envoi (résultat, montant, note, prochaine action) : le cœur d'updateOutcome (suivi/actions.ts), sans Next ; les
// tests lui passent un faux client.

type Client = SupabaseClient<Database>;

export type ChampsDuSuivi = { outcome: string; outcome_amount: number | null; outcome_note: string | null; next_action_on: string | null };

/**
 * Enregistre la suite donnée à un envoi. « Gagné » ou « Perdu » effacent la date de relance ; une date nouvelle sur un chantier
 * écarté pour l'entreprise (ou sur une lettre déjà signée ou perdue) est refusée avec la phrase de la base, avant toute écriture. Pour un message commun, les
 * lignes des autres entreprises suivent le résultat. Rend l'issue d'avant (la page de la lettre s'ouvre au premier gain) et la
 * lettre (sorte, chantier, entreprise : sa page et celle du chantier à rafraîchir).
 */
export async function noterLeSuivi(
  supabase: Client,
  draftId: string,
  champs: ChampsDuSuivi,
): Promise<{ error: string } | { avant: string | null; membresEnErreur: boolean; lettre: { kind: string | null; project_id: string; company_id: string } }> {
  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("status, outcome, next_action_on, replied_at, quoted_at, contact_id, group_member, project_id, company_id, kind")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft) return { error: "Envoi introuvable." };
  if (draft.status !== "envoye") return { error: "Seuls les envois peuvent être suivis." };
  if (draft.group_member) return { error: "Suivez ce message commun sur la carte de l'entreprise qui l'a signé." };
  // La date de relance avec l'issue : effacée pour « Gagné » / « Perdu » (la feuille de /suivi renvoie toujours la date
  // prévue) ; refusée si elle est nouvelle sur un chantier écarté, ou sur une lettre déjà signée ou perdue (dateDeRelanceAEcrire).
  const date = await dateDeRelanceAEcrire(supabase, draft, champs.outcome, champs.next_action_on);
  if ("error" in date) return { error: date.error };

  const now = new Date().toISOString();
  const milestones = nextMilestones(draft, champs.outcome, now);
  // outcome_updated_at sert de date du gain (mois gagné, « Noté gagné le ») : une note réenregistrée sur un gain ne la déplace pas.
  const stamp = draft.outcome === "gagne" && champs.outcome === "gagne" ? {} : { outcome_updated_at: now };
  const { error } = await supabase
    .from("offer_drafts")
    .update({ ...champs, next_action_on: date.date, ...stamp, ...milestones })
    .eq("id", draftId);
  if (error) return { error: "Enregistrement impossible." };
  // Gagné ou perdu : plus aucune relance proposée ne reste à envoyer (relecture du lot « ce qui manque », bloquant 1).
  if (champs.outcome === "gagne" || champs.outcome === "perdu") await ecarterRelancesAValider(supabase, draftId);
  const members = draft.contact_id
    ? await supabase
        .from("offer_drafts")
        .update({ outcome: champs.outcome, outcome_note: champs.outcome_note, ...stamp, ...milestones })
        .eq("contact_id", draft.contact_id)
        .eq("group_member", true)
        .eq("status", "envoye")
    : null;
  return { avant: draft.outcome, membresEnErreur: Boolean(members?.error), lettre: { kind: draft.kind, project_id: draft.project_id, company_id: draft.company_id } };
}
