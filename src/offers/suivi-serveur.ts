import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { ecarterRelancesAValider } from "@/followups/ecarter";
import { refusDeDateDeRelance } from "@/followups/send";
import { nextMilestones } from "./outcomes";

// Le suivi d'un envoi (résultat, montant, note, prochaine action) : le cœur d'updateOutcome (suivi/actions.ts), sans Next ; les
// tests lui passent un faux client.

type Client = SupabaseClient<Database>;

export type ChampsDuSuivi = { outcome: string; outcome_amount: number | null; outcome_note: string | null; next_action_on: string | null };

/**
 * Enregistre la suite donnée à un envoi. Une date de relance sur un chantier où il n'y a plus de relance à prévoir (gagné,
 * perdu, écarté pour l'entreprise) est refusée avec la phrase de la base, avant toute écriture. Pour un message commun, les
 * lignes des autres entreprises suivent le résultat. Rend l'issue d'avant (la page « Affaire gagnée » s'ouvre au premier gain).
 */
export async function noterLeSuivi(
  supabase: Client,
  draftId: string,
  champs: ChampsDuSuivi,
): Promise<{ error: string } | { avant: string | null; membresEnErreur: boolean }> {
  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("status, outcome, replied_at, quoted_at, contact_id, group_member, project_id, company_id")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft) return { error: "Envoi introuvable." };
  if (draft.status !== "envoye") return { error: "Seuls les envois peuvent être suivis." };
  if (draft.group_member) return { error: "Suivez ce message commun sur la carte de l'entreprise qui l'a signé." };
  // « Prévoir » / « Relancer le … » sur un chantier signé, perdu ou écarté : refusé (la même règle que la base).
  const refus = await refusDeDateDeRelance(supabase, draft, champs.outcome, champs.next_action_on);
  if (refus) return { error: refus };

  const now = new Date().toISOString();
  const milestones = nextMilestones(draft, champs.outcome, now);
  // outcome_updated_at sert de date du gain (mois gagné, « Noté gagné le ») : une note réenregistrée sur un gain ne la déplace pas.
  const stamp = draft.outcome === "gagne" && champs.outcome === "gagne" ? {} : { outcome_updated_at: now };
  const { error } = await supabase
    .from("offer_drafts")
    .update({ ...champs, ...stamp, ...milestones })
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
  return { avant: draft.outcome, membresEnErreur: Boolean(members?.error) };
}
