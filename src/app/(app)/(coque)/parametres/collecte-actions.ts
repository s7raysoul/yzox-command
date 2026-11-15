"use server";

import { revalidatePath } from "next/cache";
import { reglerCollecteDuMatin } from "@/jobs/collecte-du-matin";
import { isAdmin, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export type ReglageCollecte = { active?: boolean; error?: string; message?: string };

/**
 * Interrupteur « Collecte automatique chaque matin » des Réglages, réservé aux administrateurs (comme les autres réglages de
 * l'équipe). L'auteur du changement est l'utilisateur connecté, vérifié ici : le client admin n'a pas d'utilisateur, la
 * fonction de la base reçoit l'auteur en paramètre.
 */
export async function reglerCollecte(active: boolean): Promise<ReglageCollecte> {
  const { supabase, user } = await requireUser();
  const administrateur = await isAdmin(supabase, user.id);
  const rendu = await reglerCollecteDuMatin(createAdminClient(), { active, auteur: user.id, administrateur });
  if ("error" in rendu) return { error: rendu.error };
  // L'écran Aujourd'hui montre la ligne « La collecte automatique est arrêtée » ; les Réglages, l'auteur et la date.
  revalidatePath("/", "layout");
  return {
    active: rendu.etat.active,
    message: rendu.etat.active
      ? "Collecte automatique remise en route : elle repart au prochain matin."
      : "Collecte automatique arrêtée. Les rappels de délais continuent.",
  };
}
