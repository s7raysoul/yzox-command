"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { nextMilestones } from "@/offers/outcomes";
import { lireResultat, messageResultat } from "./resultat";

// « Gagnée » / « Perdue » sur la page de l'offre (lot 8, point 1). Même écriture que le suivi d'un envoi (updateOutcome de
// suivi/actions.ts : outcome, outcome_amount, outcome_note, outcome_updated_at et les jalons), avec deux différences qui
// empêchaient de l'appeler telle quelle : elle refuse une offre déposée dont les questions ne sont pas parties (statut
// « brouillon » ou « prêt » : « Seuls les envois peuvent être suivis »), et « Gagné » y mène à l'ancien écran « Affaire gagnée ».
// Ici : seulement une offre d'appel d'offres déposée (ou partie), jamais un message commun ; aucune redirection.

export type EtatResultat = { error?: string; message?: string } | null;

export async function noterResultatOffre(draftId: string, _prev: EtatResultat, formData: FormData): Promise<EtatResultat> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Offre introuvable." };
  const lu = lireResultat(formData);
  if ("error" in lu) return { error: lu.error };
  const { supabase } = await requireUser();
  const { data: d } = await supabase
    .from("offer_drafts")
    .select("project_id, company_id, kind, status, depose_le, outcome, replied_at, quoted_at, group_member, companies(name, short_name)")
    .eq("id", draftId)
    .maybeSingle();
  if (!d || d.kind !== "offre") return { error: "Offre introuvable." };
  if (d.group_member) return { error: "Cette offre fait partie d'une lettre commune : notez le résultat sur l'offre de l'entreprise qui l'a signée." };
  if (!d.depose_le && d.status !== "envoye") return { error: "Notez d'abord « Offre déposée » : le résultat vient après." };

  const now = new Date().toISOString();
  // outcome_updated_at est la date du gain (statistiques, rail) : un gain réenregistré (montant corrigé) ne la déplace pas.
  const date = d.outcome === lu.fields.outcome ? {} : { outcome_updated_at: now };
  const jalons = lu.fields.outcome === "en_attente" ? {} : nextMilestones(d, lu.fields.outcome, now);
  const { error } = await supabase
    .from("offer_drafts")
    .update({ ...lu.fields, ...date, ...jalons })
    .eq("id", draftId);
  if (error) return { error: "Enregistrement impossible. Réessayez." };

  revalidatePath(`/chantiers/${d.project_id}`);
  revalidatePath(`/chantiers/${d.project_id}/offre/${d.company_id}`);
  revalidatePath("/chantiers");
  revalidatePath("/statistiques");
  revalidatePath("/", "layout");
  const entreprise = d.companies ? (d.companies.short_name?.trim() || d.companies.name) : "l'entreprise";
  return { message: messageResultat(lu.fields.outcome, entreprise) };
}
