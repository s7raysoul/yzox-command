import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { ecarterRelancesAValider, remettreRelancesAValider } from "@/followups/ecarter";
import { nextMilestones } from "./outcomes";
import { lireAvantSigne, lireMontantSigne, SIGNE_SUR_LE_DEVIS, type AvantSigne } from "./signe";

// « C'est signé » et « Annuler » d'une lettre partie, sans devis (lot 8, point 7), sans Next : l'action serveur
// (_lettres/signe-actions.ts) les appelle, les tests leur passent un faux client.

type Client = SupabaseClient<Database>;

export const LETTRE_CHANGEE = "La lettre a changé entre-temps : rechargez la page. Rien n'a été noté.";
/** La relance proposée retirée par la base avec la signature (20261117460000) : « Annuler » ne la remet pas, c'est dit. */
export const RELANCE_RETIREE = "La relance qui était proposée a été retirée avec la signature : elle sera reproposée si elle est encore due.";
export const RELANCES_RETIREES = "Les relances qui étaient proposées ont été retirées avec la signature : elles seront reproposées si elles sont encore dues.";
export const DEUXIEME_RESTE_ANNULEE = "La deuxième lettre qui était en préparation a été annulée avec la signature : elle ne revient pas, préparez-en une nouvelle si besoin.";

/**
 * « C'est signé » (ou corriger le montant d'une lettre signée). Refusé : pas une lettre partie, une lettre commune, un devis de
 * cette entreprise sur ce chantier (le gain se note sur le devis : jamais compté deux fois). Dans le même geste : plus de
 * relance (la date effacée, les relances proposées écartées) ; la base annule la deuxième lettre en préparation.
 */
export async function noterSigneSur(
  supabase: Client,
  draftId: string,
  montantTexte: string,
): Promise<{ error?: string; message?: string; avant?: AvantSigne; projectId?: string }> {
  const lu = lireMontantSigne(montantTexte);
  if ("error" in lu) return { error: lu.error };
  const { data: d } = await supabase
    .from("offer_drafts")
    .select("project_id, company_id, kind, status, group_member, outcome, outcome_amount, next_action_on, outcome_updated_at, replied_at, quoted_at, companies(name, short_name)")
    .eq("id", draftId)
    .maybeSingle();
  if (!d) return { error: "Lettre introuvable." };
  if (d.kind !== "prise_de_contact") return { error: "Pour une offre d'appel d'offres, notez « Gagnée » sur la page de l'offre." };
  if (d.status !== "envoye") return { error: "Cette lettre n'est pas encore partie : notez d'abord qu'elle est partie." };
  if (d.group_member) return { error: "Cette lettre fait partie d'une lettre commune : notez-le sur la lettre de l'entreprise qui l'a signée." };
  // Le gain se note sur le devis quand il y en a un encore vivant : une lettre signée et un devis signé compteraient deux gains.
  // Seulement un devis encore vivant (ni perdu ni abandonné : devisVivant) ; des devis tous perdus laissent noter la lettre.
  const { count: devis, error: erreurDevis } = await supabase
    .from("quotes")
    .select("id", { count: "exact", head: true })
    .eq("project_id", d.project_id)
    .eq("company_id", d.company_id)
    .or("outcome.is.null,outcome.neq.perdu");
  if (erreurDevis) return { error: "Lecture du chantier impossible. Réessayez." };
  if ((devis ?? 0) > 0) return { error: SIGNE_SUR_LE_DEVIS };
  const dejaSignee = d.outcome === "gagne";
  // Ce que la signature retire, compté AVANT de l'écrire (la base le retire dans la même écriture) : la deuxième lettre en
  // préparation (annulée, 20261117340000) et les relances par e-mail proposées (retirées, 20261117460000). « Annuler » le dira.
  const [{ count: enPreparation }, { count: proposees }] = dejaSignee
    ? [{ count: 0 }, { count: 0 }]
    : await Promise.all([
        supabase.from("relances_postales").select("id", { count: "exact", head: true }).eq("draft_id", draftId).eq("statut", "preparation"),
        supabase.from("follow_ups").select("id", { count: "exact", head: true }).eq("draft_id", draftId).eq("status", "a_valider"),
      ]);

  const now = new Date().toISOString();
  const ecriture = supabase
    .from("offer_drafts")
    .update({
      outcome: "gagne",
      outcome_amount: lu.montant,
      // Plus de relance : c'est signé.
      next_action_on: null,
      // La date du gain ne bouge pas quand on corrige seulement le montant.
      ...(dejaSignee ? {} : { outcome_updated_at: now }),
      ...nextMilestones(d, "gagne", now),
    })
    .eq("id", draftId)
    .eq("status", "envoye")
    .eq("kind", "prise_de_contact");
  // Seulement sur la lettre telle qu'elle a été lue (son résultat) : un autre geste entre-temps, rien n'est écrit.
  const { data: ecrit, error } = await (d.outcome === null ? ecriture.is("outcome", null) : ecriture.eq("outcome", d.outcome)).select("id");
  if (error) return { error: "Enregistrement impossible. Réessayez." };
  if (!ecrit?.length) return { error: LETTRE_CHANGEE };
  // Sans la base 20261117460000 (qui les retire elle-même) : écartées ici, et remises par « Annuler ».
  const relancesEcartees = dejaSignee ? [] : await ecarterRelancesAValider(supabase, draftId);

  const entreprise = d.companies ? d.companies.short_name?.trim() || d.companies.name : "l'entreprise";
  const avant: AvantSigne = {
    outcome: d.outcome,
    outcome_amount: d.outcome_amount,
    next_action_on: d.next_action_on,
    outcome_updated_at: d.outcome_updated_at,
    replied_at: d.replied_at,
    quoted_at: d.quoted_at,
    relancesEcartees,
    relancesProposees: proposees ?? 0,
    deuxiemeAnnulee: (enPreparation ?? 0) > 0,
  };
  return {
    message: dejaSignee ? "Montant corrigé." : `C'est signé : le chantier passe à « Signé » pour ${entreprise}.`,
    // Corriger le montant d'une lettre déjà signée ne se défait pas par « Annuler » (rien à remettre d'autre que le montant).
    avant: dejaSignee ? undefined : avant,
    projectId: d.project_id,
  };
}

/**
 * « Annuler » après « C'est signé » : remet ce qu'il y avait (résultat, montant, date de relance, date, jalons des
 * statistiques), seulement si elle est toujours signée. Les relances proposées, la base les a retirées avec la signature
 * (20261117460000) : elles ne reviennent pas (la tâche du matin les repropose si elles sont encore dues), et c'est dit ; sans
 * cette base, celles que le code avait écartées sont remises. Une deuxième lettre annulée par la signature ne revient pas : dit.
 */
export async function annulerSigneSur(supabase: Client, draftId: string, avantBrut: unknown): Promise<{ error?: string; message?: string; projectId?: string }> {
  const avant = lireAvantSigne(avantBrut);
  if (!avant) return { error: "Rien à annuler." };
  const { data, error } = await supabase
    .from("offer_drafts")
    .update({
      outcome: avant.outcome,
      outcome_amount: avant.outcome_amount,
      next_action_on: avant.next_action_on,
      outcome_updated_at: avant.outcome_updated_at,
      // Les jalons d'avant : sinon les statistiques compteraient une réponse et un devis qui n'ont jamais existé.
      ...(avant.replied_at !== undefined ? { replied_at: avant.replied_at } : {}),
      ...(avant.quoted_at !== undefined ? { quoted_at: avant.quoted_at } : {}),
    })
    .eq("id", draftId)
    .eq("outcome", "gagne")
    .select("project_id");
  if (error) return { error: "Annulation impossible. Réessayez." };
  if (!data?.length) return { error: "Elle n'est plus notée signée : rien n'a changé." };
  const remises = await remettreRelancesAValider(supabase, draftId, avant.relancesEcartees ?? []);
  // Proposées avant la signature, et pas toutes remises : retirées par la base, elles ne reviennent pas.
  const perdues = Math.max(0, (avant.relancesProposees ?? 0) - remises);
  const phrases = ["Signature annulée.", perdues > 1 ? RELANCES_RETIREES : perdues === 1 ? RELANCE_RETIREE : null, avant.deuxiemeAnnulee ? DEUXIEME_RESTE_ANNULEE : null];
  return { message: phrases.filter(Boolean).join(" "), projectId: data[0].project_id };
}
