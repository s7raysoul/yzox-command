"use server";

import { titreAffiche } from "@/chantiers/aujourdhui";
import { lirePage, LIGNES_MAX } from "@/chantiers/lecture";
import { getChoix } from "@/companies/choix-serveur";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { keepProject, type TriageResult } from "../tri/actions";

// Écran Aujourd'hui : ce qui lui manque pour décider, à côté des décisions du Tri (tri/actions.ts : keepProject, discardProject,
// snoozeProject, undoDecision, decideLiasse, undoLiasse), appelées telles quelles.

/** Même borne que decideLiasse (et decide_liasse) : 300 chantiers par geste. */
const MAX_GROUPE = 300;

/**
 * « Garder » d'un appui : la décision vaut pour tout le chantier, donc pour les entreprises cochées d'office
 * (entreprisesACocher, src/chantiers/aujourdhui.ts, à partir de chantiers_page) ou choisies dans « Changer ». Le serveur retire
 * celles qui ont déjà écrit pour ce chantier (seul lui le sait, comme le Tri ne les coche pas), puis keepProject tel quel. Rend
 * les entreprises gardées, pour que le message les nomme toutes.
 */
export async function garderChantier(projectId: string, entreprises: string[]): Promise<TriageResult & { entreprises?: string[] }> {
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Projet introuvable." };
  const demandees = Array.isArray(entreprises) ? [...new Set(entreprises.map(String))].filter((id) => UUID_RE.test(id)) : [];
  if (demandees.length === 0) return { error: "Aucune entreprise n'est cochée : choisissez pour qui le garder." };
  const { supabase } = await requireUser();
  const { data: envoyes, error } = await supabase.from("offer_drafts").select("company_id").eq("project_id", projectId).eq("status", "envoye");
  if (error) return { error: "Lecture des envois impossible : réessayez." };
  const ont = new Set((envoyes ?? []).map((d) => d.company_id));
  const ids = demandees.filter((id) => !ont.has(id));
  if (ids.length === 0) return { error: "Ces entreprises ont déjà écrit pour ce chantier : rien à garder de plus." };
  const resultat = await keepProject(projectId, ids);
  return resultat.error ? resultat : { ...resultat, entreprises: ids };
}

export type ChantierDuGroupe = {
  projectId: string;
  commune: string | null;
  /** Titre court (titreAffiche), sinon le titre. */
  titre: string | null;
  canton: string | null;
  sorte: string;
  taille: "petit" | "moyen" | "grand" | null;
};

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
      chantiers: lignes
        .slice(0, MAX_GROUPE)
        // Dans l'ordre de la base : les plus pertinents, puis les plus gros, d'abord.
        .map((l) => ({ projectId: l.projectId!, commune: l.commune, titre: titreAffiche(l), canton: l.canton, sorte: l.sorte, taille: l.taille })),
    };
  } catch (error) {
    console.error("Aujourd'hui : lecture du groupe", error);
    return { error: "Lecture impossible : réessayez." };
  }
}
