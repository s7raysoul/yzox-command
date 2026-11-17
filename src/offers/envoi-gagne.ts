import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Un envoi gagné qui porte le suivi d'après-gain (le début des travaux) : la ligne de l'entreprise signataire (jamais un membre
// d'une lettre commune), gagnée, et partie par l'application OU déposée (une offre remise sur simap, en main propre : statut
// « prêt » ou « brouillon », depose_le posé). La règle des statistiques depuis 20261117440000 (parti ou déposé). Une seule règle
// pour l'écriture (today/debut-travaux.ts), la lecture (agenda/events.ts) et l'écran (offers/debut-envoi.ts). Aucune dépendance (des types seulement).

export type EnvoiPourLeGain = { status: string; depose_le?: string | null; group_member: boolean | null; outcome: string | null };

/** Parti par l'application, ou déposé. */
export const partiOuDepose = (d: Pick<EnvoiPourLeGain, "status" | "depose_le">) => d.status === "envoye" || Boolean(d.depose_le);

/**
 * L'envoi gagné porte-t-il le début des travaux ? (La carte « Début des travaux » peut s'afficher.) Un gain par chantier et
 * par entreprise (20261117440000) : quand l'entreprise a un devis gagné sur ce chantier, c'est le devis qui le porte (devisGagne).
 */
export const porteLeDebutDesTravaux = (d: EnvoiPourLeGain | null | undefined, { devisGagne = false }: { devisGagne?: boolean } = {}): boolean =>
  Boolean(d) && partiOuDepose(d!) && !d!.group_member && d!.outcome === "gagne" && !devisGagne;

/** Refus d'écrire le début des travaux d'une lettre ou d'une offre quand l'entreprise a un devis gagné sur le chantier. */
export const DEBUT_SUR_LE_DEVIS = "Le début des travaux se fixe sur le devis signé.";

/**
 * L'entreprise a-t-elle un devis gagné sur ce chantier ? null : la lecture a manqué (l'écriture refuse alors sans rien écrire,
 * la carte ne s'affiche pas).
 */
export async function devisGagneSurLeChantier(supabase: SupabaseClient<Database>, projectId: string, companyId: string): Promise<boolean | null> {
  const { count, error } = await supabase.from("quotes").select("id", { count: "exact", head: true }).eq("project_id", projectId).eq("company_id", companyId).eq("outcome", "gagne");
  return error ? null : (count ?? 0) > 0;
}

/** Le même « parti ou déposé », en filtre PostgREST (.or) pour une requête sur offer_drafts. */
export const FILTRE_PARTI_OU_DEPOSE = "status.eq.envoye,depose_le.not.is.null";
