"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { noterResultatSur } from "@/offers/resultat-serveur";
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
  const r = await noterResultatSur(supabase, draftId, lu.fields);
  if (r.error) return { error: r.error };
  revalidatePath(`/chantiers/${r.projectId}`);
  revalidatePath(`/chantiers/${r.projectId}/offre/${r.companyId}`);
  revalidatePath("/chantiers");
  revalidatePath("/statistiques");
  revalidatePath("/", "layout");
  return { message: messageResultat(lu.fields.outcome, r.entreprise ?? "l'entreprise", r.relancesRetirees ?? 0) };
}
