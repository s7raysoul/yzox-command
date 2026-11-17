import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/documents/status";
import type { Database } from "@/lib/database.types";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { UUID_RE, isIsoDay } from "@/lib/validation";

// Le début des travaux d'une affaire gagnée (devis, ou envoi d'offre gagné) : posé, déplacé ou effacé. Il entre dans les
// Délais (buildAgendaEvents) et dans le calendrier abonné (agenda.ics) ; effacé (null), il en sort : les deux ne lisent
// que les dates posées. Le client n'est jamais prévenu ici.

/** Refus d'« Annuler » (lu derrière « Annulation impossible : ») : le jeton ne vaut plus. */
export const DATE_PLUS_REMISE = "la date ne peut plus être remise. Choisissez-la à nouveau.";

export const BORNES_DEBUT = "Choisissez une date entre le mois dernier et dans deux ans.";

/** La date à écrire, ou le refus. `null` : effacer. */
export function lireDebut(day: string | null, today: string): { day: string | null } | { error: string } {
  if (day === null) return { day: null };
  if (!isIsoDay(day) || day < addDays(today, -30) || day > addDays(today, 730)) return { error: BORNES_DEBUT };
  return { day };
}

/**
 * Écrit (ou efface) la date ; seulement la ligne gagnée d'un envoi (l'entreprise signataire). `remise` (« Annuler » après
 * « Effacer » seulement, la date venant du jeton du serveur) : la date effacée revient telle qu'elle était, même passée,
 * et seulement si aucune autre n'a été posée depuis.
 */
export async function ecrireDebut(
  supabase: SupabaseClient<Database>,
  kind: "devis" | "envoi",
  id: string,
  day: string | null,
  today: string,
  { remise = false, marque }: { remise?: boolean; marque?: string } = {},
): Promise<{ error: string } | { ok: true; marque: string | null }> {
  if ((kind !== "devis" && kind !== "envoi") || !UUID_RE.test(id)) return { error: "Affaire introuvable." };
  const lu = remise ? (day !== null && isIsoDay(day) ? { day } : { error: DATE_PLUS_REMISE }) : lireDebut(day, today);
  if ("error" in lu) return lu;
  const base =
    kind === "devis"
      ? supabase.from("quotes").update({ works_start_on: lu.day }).eq("id", id)
      : // Envoi : seule la ligne de l'entreprise signataire, gagnée, porte le suivi.
        supabase.from("offer_drafts").update({ works_start_on: lu.day }).eq("id", id).eq("status", "envoye").eq("group_member", false).eq("outcome", "gagne");
  // La remise ne vaut que pour la ligne telle que l'effacement l'a laissée (sa marque updated_at, dans le jeton) : une date
  // posée puis effacée de nouveau depuis, ou tout autre changement, et l'ancien jeton ne remet plus rien.
  if (remise && !marque) return { error: DATE_PLUS_REMISE };
  const { data, error } = await (remise ? base.is("works_start_on", null).eq("updated_at", marque!) : base).select("id, updated_at");
  if (error) return { error: "Enregistrement impossible." };
  if (!data?.length) {
    if (remise) return { error: "la date a changé depuis l'effacement. Rien n'a été annulé." };
    return { error: kind === "devis" ? "Devis introuvable." : "Envoi gagné introuvable." };
  }
  return { ok: true, marque: data[0].updated_at ?? null };
}

/** La date posée maintenant (pour la rendre par « Annuler »), ou null. */
export async function lireLeDebut(supabase: SupabaseClient<Database>, kind: "devis" | "envoi", id: string): Promise<string | null> {
  if ((kind !== "devis" && kind !== "envoi") || !UUID_RE.test(id)) return null;
  const { data } =
    kind === "devis"
      ? await supabase.from("quotes").select("works_start_on").eq("id", id).maybeSingle()
      : await supabase.from("offer_drafts").select("works_start_on").eq("id", id).maybeSingle();
  return data?.works_start_on ?? null;
}

/**
 * Le jeton d'« Annuler » après « Effacer » : l'affaire, la date effacée et la marque de la ligne laissée par CET effacement
 * (updated_at), chiffrés et authentifiés par la clé du serveur.
 */
export function jetonDuDebutEfface(r: { kind: "devis" | "envoi"; id: string; day: string; marque: string }): string {
  return encryptSecret(JSON.stringify({ k: r.kind, i: r.id, d: r.day, m: r.marque }));
}

/** La date effacée et la marque relues, seulement pour cette affaire et un jeton intact ; null sinon. */
export function lireJetonDuDebutEfface(jeton: unknown, kind: string, id: string): { day: string; marque: string } | null {
  if (typeof jeton !== "string" || jeton.length > 2000) return null;
  try {
    const lu = JSON.parse(decryptSecret(jeton)) as { k?: unknown; i?: unknown; d?: unknown; m?: unknown };
    return lu.k === kind && lu.i === id && typeof lu.d === "string" && isIsoDay(lu.d) && typeof lu.m === "string" && lu.m ? { day: lu.d, marque: lu.m } : null;
  } catch {
    return null;
  }
}
