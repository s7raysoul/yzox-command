"use server";

import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { saveQuote } from "@/app/(app)/(coque)/entreprises/[id]/devis/actions";

// Enregistrement tout seul de la page v4 du devis (lot 5) : la même action que l'ancien écran (saveQuote : contrôles, devis
// signé refusé, envoi en suspens refusé, version relue, totaux recalculés), puis la version enregistrée, relue, pour que
// l'écran continue d'enregistrer sans recharger la page. Aucune logique de plus.
export async function enregistrerLeDevis(quoteId: string, formData: FormData): Promise<{ error?: string; version?: number }> {
  const r = await saveQuote(quoteId, null, formData);
  if (!r || r.error) return { error: r?.error ?? "Enregistrement impossible. Réessayez." };
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { supabase } = await requireUser();
  const { data } = await supabase.from("quotes").select("version").eq("id", quoteId).maybeSingle();
  if (!data) return { error: "Devis introuvable." };
  return { version: data.version };
}
