import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// « Ouverte dans la messagerie le … » (lot 4) : la lettre ouverte dans la messagerie du patron, pas encore dite partie, passe
// dans « Est-elle partie ? » (lettres_et_offres). La base pose la date (lettre_ouverte_messagerie, la première date gardée) ;
// « Oui, il est parti » la fait sortir. Rien n'est envoyé.

type Client = SupabaseClient<Database>;

const PHRASES: Record<string, string> = {
  "42501": "Ce geste est réservé à l'équipe : reconnectez-vous, puis réessayez.",
  P0002: "Cette lettre ou cette offre n'existe plus : rechargez la page.",
};

/** Pose (ouverte vrai) ou retire la marque « ouverte dans la messagerie ». Les refus de la base sont dits en clair. */
export async function noterOuverteMessagerie(
  supabase: Client,
  draftId: string,
  ouverte = true,
): Promise<{ error?: string; ouverteLe?: string | null; deja?: boolean }> {
  const { data, error } = await supabase.rpc("lettre_ouverte_messagerie", { p_draft: draftId, p_ouverte: ouverte });
  if (error) {
    // 55000 : la phrase de la base (« Cette lettre est déjà partie. », « Cette lettre a été écartée. »).
    if (error.code === "55000" && error.message) return { error: error.message };
    return { error: PHRASES[error.code ?? ""] ?? "Enregistrement impossible : réessayez." };
  }
  const r = (data ?? {}) as { ouverte_messagerie_le?: string | null; deja?: boolean };
  return { ouverteLe: r.ouverte_messagerie_le ?? null, deja: r.deja === true };
}
