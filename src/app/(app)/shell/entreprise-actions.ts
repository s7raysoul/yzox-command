"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { COOKIE_ENTREPRISE } from "@/companies/choix";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";

// Réglage de cet appareil, comme Affichage : 400 jours (plafond des navigateurs), jamais lu par le script de la page.
const OPTIONS = {
  path: "/",
  maxAge: 34_560_000,
  sameSite: "lax",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
} as const;

/**
 * Choix d'entreprise de cet appareil ; null : « Toutes les entreprises » (le cookie est effacé). refresh() rend la page
 * affichée avec le nouveau choix ; cookies.set vide le cache client du routeur pour les autres pages.
 */
export async function choisirEntreprise(id: string | null): Promise<{ error?: string }> {
  const { supabase } = await requireUser();
  const jar = await cookies();
  if (id === null) {
    jar.delete(COOKIE_ENTREPRISE);
  } else {
    if (typeof id !== "string" || !UUID_RE.test(id)) return { error: "Entreprise introuvable." };
    // Seule une entreprise active se choisit : une inconnue ou désactivée laisse le choix tel qu'il était.
    const { data, error } = await supabase.from("companies").select("id, is_active").eq("id", id.toLowerCase()).maybeSingle();
    if (error) return { error: "Choix non enregistré. Réessayez." };
    if (!data?.is_active) return { error: "Entreprise introuvable." };
    jar.set(COOKIE_ENTREPRISE, data.id, OPTIONS);
  }
  // Aucun chemin à revalider : rien n'a changé en base, seule la page affichée se redessine avec le cookie.
  refresh();
  return {};
}
