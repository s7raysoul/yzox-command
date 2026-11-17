"use server";

import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { saveQuote } from "@/app/(app)/(coque)/entreprises/[id]/devis/actions";

// Enregistrement tout seul de la page v4 du devis (lot 5) : la même action que l'ancien écran (saveQuote : contrôles, devis
// signé refusé, envoi en suspens refusé, version relue, totaux recalculés), puis la version enregistrée, relue, pour que
// l'écran continue d'enregistrer sans recharger la page. Aucune logique de plus.
export async function enregistrerLeDevis(
  quoteId: string,
  formData: FormData,
): Promise<{ error?: string; version?: number; empreinte?: string; avis?: string; aConfirmer?: boolean; conflit?: boolean }> {
  const r = await saveQuote(quoteId, null, formData);
  // `conflit` passe tel quel : l'écran propose « Recharger » (jamais « Réessayer », qui renverrait la même vieille version).
  if (!r || r.error) return { error: r?.error ?? "Enregistrement impossible. Réessayez.", aConfirmer: r?.aConfirmer, conflit: r?.conflit };
  // saveQuote rend la version qu'il a écrite (troisième vague) ; sans elle, on la relit.
  // Avec l'empreinte des postes écrits (à renvoyer au prochain enregistrement) ; un champ refusé (champs) se dit au patron.
  if (typeof r.version === "number") return { version: r.version, empreinte: r.empreinte, avis: r.champs ? r.message : undefined };
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { supabase } = await requireUser();
  const { data } = await supabase.from("quotes").select("version").eq("id", quoteId).maybeSingle();
  if (!data) return { error: "Devis introuvable." };
  return { version: data.version };
}
