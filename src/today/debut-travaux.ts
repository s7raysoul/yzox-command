import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/documents/status";
import type { Database } from "@/lib/database.types";
import { UUID_RE, isIsoDay } from "@/lib/validation";

// Le début des travaux d'une affaire gagnée (devis, ou envoi d'offre gagné) : posé, déplacé ou effacé. Il entre dans les
// Délais (buildAgendaEvents) et dans le calendrier abonné (agenda.ics) ; effacé (null), il en sort : les deux ne lisent
// que les dates posées. Le client n'est jamais prévenu ici.

export const BORNES_DEBUT = "Choisissez une date entre le mois dernier et dans deux ans.";

/** La date à écrire, ou le refus. `null` : effacer. */
export function lireDebut(day: string | null, today: string): { day: string | null } | { error: string } {
  if (day === null) return { day: null };
  if (!isIsoDay(day) || day < addDays(today, -30) || day > addDays(today, 730)) return { error: BORNES_DEBUT };
  return { day };
}

/** Écrit (ou efface) la date ; seulement la ligne gagnée d'un envoi (l'entreprise signataire). */
export async function ecrireDebut(
  supabase: SupabaseClient<Database>,
  kind: "devis" | "envoi",
  id: string,
  day: string | null,
  today: string,
): Promise<{ error: string } | { ok: true }> {
  if ((kind !== "devis" && kind !== "envoi") || !UUID_RE.test(id)) return { error: "Affaire introuvable." };
  const lu = lireDebut(day, today);
  if ("error" in lu) return lu;
  const { data, error } =
    kind === "devis"
      ? await supabase.from("quotes").update({ works_start_on: lu.day }).eq("id", id).select("id")
      : // Envoi : seule la ligne de l'entreprise signataire, gagnée, porte le suivi.
        await supabase
          .from("offer_drafts")
          .update({ works_start_on: lu.day })
          .eq("id", id)
          .eq("status", "envoye")
          .eq("group_member", false)
          .eq("outcome", "gagne")
          .select("id");
  if (error) return { error: "Enregistrement impossible." };
  if (!data?.length) return { error: kind === "devis" ? "Devis introuvable." : "Envoi gagné introuvable." };
  return { ok: true };
}
