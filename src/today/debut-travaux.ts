import { DEBUT_SUR_LE_DEVIS, FILTRE_PARTI_OU_DEPOSE, devisGagneSurLeChantier } from "@/offers/envoi-gagne";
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
 * Écrit (ou efface) la date ; seulement la ligne gagnée d'un envoi (l'entreprise signataire), parti ou déposé. `remise` (« Annuler » après
 * « Effacer » seulement, la date venant du jeton du serveur) : la date effacée revient telle qu'elle était, même passée,
 * et seulement si aucune autre n'a été posée depuis.
 */
export async function ecrireDebut(
  supabase: SupabaseClient<Database>,
  kind: "devis" | "envoi",
  id: string,
  day: string | null,
  today: string,
  { remise = false }: { remise?: boolean } = {},
): Promise<{ error: string } | { ok: true }> {
  if ((kind !== "devis" && kind !== "envoi") || !UUID_RE.test(id)) return { error: "Affaire introuvable." };
  const lu = remise ? (day !== null && isIsoDay(day) ? { day } : { error: DATE_PLUS_REMISE }) : lireDebut(day, today);
  if ("error" in lu) return lu;
  // Un gain par chantier et par entreprise : l'entreprise a un devis gagné sur ce chantier, le début des travaux se fixe sur lui.
  if (kind === "envoi") {
    const { data: lettre } = await supabase.from("offer_drafts").select("project_id, company_id").eq("id", id).maybeSingle();
    const devisGagne = lettre ? await devisGagneSurLeChantier(supabase, lettre.project_id, lettre.company_id) : false;
    if (devisGagne === null) return { error: "Enregistrement impossible." };
    if (devisGagne) return { error: DEBUT_SUR_LE_DEVIS };
  }
  const base =
    kind === "devis"
      ? supabase.from("quotes").update({ works_start_on: lu.day }).eq("id", id)
      : // Envoi : seule la ligne de l'entreprise signataire, gagnée, partie ou déposée, porte le suivi (porteLeDebutDesTravaux).
        supabase.from("offer_drafts").update({ works_start_on: lu.day }).eq("id", id).or(FILTRE_PARTI_OU_DEPOSE).eq("group_member", false).eq("outcome", "gagne");
  // La remise ne s'écrit que si aucune date n'a été posée depuis l'effacement (dans la même écriture). Les autres écritures
  // de la ligne (consultations du client, lieu relocalisé) n'y changent rien.
  const { data, error } = await (remise ? base.is("works_start_on", null) : base).select("id");
  if (error) return { error: "Enregistrement impossible." };
  if (!data?.length) {
    if (remise) return { error: "une autre date a été posée depuis. Rien n'a été annulé." };
    return { error: kind === "devis" ? "Devis introuvable." : "Envoi gagné introuvable." };
  }
  return { ok: true };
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
 * Combien de temps vaut le jeton d'« Annuler » : le message « Annuler » ne reste que trente secondes ; deux minutes laissent
 * de la marge au réseau. Passé ce délai, l'ancien jeton ne remet plus rien (« A effacée, B posée, B effacée » : le jeton de A
 * a expiré, sauf si tout se fait en moins de deux minutes ; la date remise serait alors A au lieu de rien, jamais à la place
 * d'une date posée).
 */
export const DUREE_DU_JETON_MS = 2 * 60_000;

/** Le jeton d'« Annuler » après « Effacer » : l'affaire, la date effacée et l'instant de l'effacement, chiffrés et authentifiés. */
export function jetonDuDebutEfface(r: { kind: "devis" | "envoi"; id: string; day: string }, maintenant = Date.now()): string {
  return encryptSecret(JSON.stringify({ k: r.kind, i: r.id, d: r.day, t: maintenant }));
}

/** La date effacée relue, seulement pour cette affaire, un jeton intact et encore valable ; null sinon. */
export function lireJetonDuDebutEfface(jeton: unknown, kind: string, id: string, maintenant = Date.now()): string | null {
  if (typeof jeton !== "string" || jeton.length > 2000) return null;
  try {
    const lu = JSON.parse(decryptSecret(jeton)) as { k?: unknown; i?: unknown; d?: unknown; t?: unknown };
    if (lu.k !== kind || lu.i !== id || typeof lu.d !== "string" || !isIsoDay(lu.d) || typeof lu.t !== "number") return null;
    const age = maintenant - lu.t;
    return age >= 0 && age <= DUREE_DU_JETON_MS ? lu.d : null;
  } catch {
    return null;
  }
}
