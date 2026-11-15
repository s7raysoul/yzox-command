"use server";

import { lirePage, LIGNES_MAX } from "@/chantiers/lecture";
import { getChoix } from "@/companies/choix-serveur";
import { requireUser } from "@/lib/auth";

// Écran Aujourd'hui : la seule lecture qui lui manque pour décider. Les décisions elles-mêmes sont celles du Tri
// (tri/actions.ts : keepProject, discardProject, snoozeProject, undoDecision, decideLiasse, undoLiasse), appelées telles quelles.

/** Même borne que decideLiasse (et decide_liasse) : 300 chantiers par geste. */
const MAX_GROUPE = 300;

export type ChantierDuGroupe = { projectId: string; commune: string | null; titre: string | null };

/**
 * Les chantiers d'un groupe à mettre de côté en bloc, pour le choix d'entreprises de l'appareil : la liste « en_bloc » de
 * chantiers_page (une lecture, son propre nombre), filtrée sur le groupe que la base a mis dans chaque ligne. Le panneau montre
 * ce nombre-là et décide sur ces chantiers-là ; decide_liasse ne vise que ceux qui sont encore dans le groupe.
 */
export async function lireGroupe(
  groupe: "autre_metier" | "sans_contact",
): Promise<{ error?: string; total?: number; chantiers?: ChantierDuGroupe[] }> {
  if (groupe !== "autre_metier" && groupe !== "sans_contact") return { error: "Groupe inconnu." };
  const [{ supabase }, choix] = await Promise.all([requireUser(), getChoix()]);
  try {
    const page = await lirePage(supabase, { entreprises: choix ? [choix.id] : null, liste: "en_bloc", limite: LIGNES_MAX });
    const lignes = page.lignes.filter((l) => l.groupe === groupe && l.projectId);
    return {
      total: lignes.length,
      chantiers: lignes.slice(0, MAX_GROUPE).map((l) => ({ projectId: l.projectId!, commune: l.commune, titre: l.titre })),
    };
  } catch (error) {
    console.error("Aujourd'hui : lecture du groupe", error);
    return { error: "Lecture impossible : réessayez." };
  }
}
