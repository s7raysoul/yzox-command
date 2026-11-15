"use server";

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
 * Entreprises que « Garder » coche par défaut, comme le Tri (tri/load.ts) : toutes les entreprises actives que le chantier
 * concerne (project_matches, score 2 ou plus), quelle que soit l'entreprise choisie à l'écran, sauf celles qui ont déjà écrit
 * pour ce chantier. Le meilleur score d'abord, puis l'ordre alphabétique (le signataire probable de keepProject).
 */
async function entreprisesConcernees(projectId: string) {
  const { supabase } = await requireUser();
  const [{ data: matches, error }, { data: companies }, { data: envoyes }] = await Promise.all([
    supabase.from("project_matches").select("company_id, score").eq("project_id", projectId).gte("score", 2),
    supabase.from("companies").select("id, name, is_active"),
    supabase.from("offer_drafts").select("company_id").eq("project_id", projectId).eq("status", "envoye"),
  ]);
  if (error) return null;
  const actives = new Map((companies ?? []).filter((c) => c.is_active).map((c) => [c.id, c.name]));
  const ont = new Set((envoyes ?? []).map((d) => d.company_id));
  return (matches ?? [])
    .flatMap((m) => (m.company_id && actives.has(m.company_id) && !ont.has(m.company_id) ? [{ id: m.company_id, score: m.score ?? 0 }] : []))
    .sort((a, b) => b.score - a.score || actives.get(a.id)!.localeCompare(actives.get(b.id)!, "fr"))
    .map((c) => c.id);
}

/**
 * « Garder » d'un appui : la décision vaut pour tout le chantier, donc pour toutes les entreprises concernées (lues ici, sans le
 * filtre de l'écran), puis keepProject tel quel. entreprises : le choix fait dans « Changer » (sinon celles du chantier).
 * Rend aussi les entreprises gardées, pour que le message les nomme toutes.
 */
export async function garderChantier(projectId: string, entreprises?: string[]): Promise<TriageResult & { entreprises?: string[] }> {
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Projet introuvable." };
  let ids = Array.isArray(entreprises) ? [...new Set(entreprises.map(String))] : null;
  if (!ids) {
    ids = await entreprisesConcernees(projectId);
    if (ids === null) return { error: "Lecture des entreprises impossible : réessayez." };
    if (ids.length === 0) return { error: "Aucune entreprise n'est concernée par ce chantier : choisissez pour qui le garder." };
  }
  const resultat = await keepProject(projectId, ids);
  return resultat.error ? resultat : { ...resultat, entreprises: ids };
}

export type ChantierDuGroupe = { projectId: string; commune: string | null; titre: string | null; canton: string | null; sorte: string };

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
        .map((l) => ({ projectId: l.projectId!, commune: l.commune, titre: l.titre, canton: l.canton, sorte: l.sorte })),
    };
  } catch (error) {
    console.error("Aujourd'hui : lecture du groupe", error);
    return { error: "Lecture impossible : réessayez." };
  }
}
