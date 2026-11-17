"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { nextMilestones } from "@/offers/outcomes";
import { lireAvantSigne, lireMontantSigne, type AvantSigne } from "@/offers/signe";

// « C'est signé » dans « Sa réponse » d'une lettre partie (lot 8, point 7) : la lettre gagnée, avec son montant facultatif ; le
// chantier passe à « Signé » pour l'entreprise (le rail lit offer_drafts.outcome) et compte dans les statistiques, sans devis.
// Même écriture que le suivi (updateOutcome : outcome, outcome_amount, outcome_updated_at, jalons), sans sa redirection vers
// l'ancien écran « Affaire gagnée ». « Annuler » (annulerSigne) remet ce qu'il y avait, seulement si elle est toujours signée.

function revalider(projectId: string) {
  revalidatePath(`/chantiers/${projectId}`);
  revalidatePath("/chantiers");
  revalidatePath("/statistiques");
  revalidatePath("/", "layout");
}

export async function noterSigne(draftId: string, montantTexte: string): Promise<{ error?: string; message?: string; avant?: AvantSigne }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const lu = lireMontantSigne(montantTexte);
  if ("error" in lu) return { error: lu.error };
  const { supabase } = await requireUser();
  const { data: d } = await supabase
    .from("offer_drafts")
    .select("project_id, kind, status, group_member, outcome, outcome_amount, next_action_on, outcome_updated_at, replied_at, quoted_at, companies(name, short_name)")
    .eq("id", draftId)
    .maybeSingle();
  if (!d) return { error: "Lettre introuvable." };
  if (d.kind !== "prise_de_contact") return { error: "Pour une offre d'appel d'offres, notez « Gagnée » sur la page de l'offre." };
  if (d.status !== "envoye") return { error: "Cette lettre n'est pas encore partie : notez d'abord qu'elle est partie." };
  if (d.group_member) return { error: "Cette lettre fait partie d'une lettre commune : notez-le sur la lettre de l'entreprise qui l'a signée." };
  const now = new Date().toISOString();
  const avant: AvantSigne = { outcome: d.outcome === "gagne" ? "en_attente" : d.outcome, outcome_amount: d.outcome_amount, next_action_on: d.next_action_on, outcome_updated_at: d.outcome_updated_at };
  const { error } = await supabase
    .from("offer_drafts")
    .update({
      outcome: "gagne",
      outcome_amount: lu.montant,
      // Plus de relance : c'est signé.
      next_action_on: null,
      // La date du gain ne bouge pas quand on corrige seulement le montant.
      ...(d.outcome === "gagne" ? {} : { outcome_updated_at: now }),
      ...nextMilestones(d, "gagne", now),
    })
    .eq("id", draftId)
    .eq("status", "envoye");
  if (error) return { error: "Enregistrement impossible. Réessayez." };
  revalider(d.project_id);
  const entreprise = d.companies ? d.companies.short_name?.trim() || d.companies.name : "l'entreprise";
  return {
    message: d.outcome === "gagne" ? "Montant corrigé." : `C'est signé : le chantier passe à « Signé » pour ${entreprise}.`,
    // Corriger le montant d'une lettre déjà signée ne se défait pas par « Annuler » (rien à remettre d'autre que le montant).
    avant: d.outcome === "gagne" ? undefined : avant,
  };
}

export async function annulerSigne(draftId: string, avantBrut: unknown): Promise<{ error?: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const avant = lireAvantSigne(avantBrut);
  if (!avant) return { error: "Rien à annuler." };
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("offer_drafts")
    .update({ outcome: avant.outcome, outcome_amount: avant.outcome_amount, next_action_on: avant.next_action_on, outcome_updated_at: avant.outcome_updated_at })
    .eq("id", draftId)
    .eq("outcome", "gagne")
    .select("project_id");
  if (error) return { error: "Annulation impossible. Réessayez." };
  if (!data?.length) return { error: "Elle n'est plus notée signée : rien n'a changé." };
  revalider(data[0].project_id);
  return {};
}
