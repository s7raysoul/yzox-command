"use server";

import { revalidatePath } from "next/cache";
import { titreAffiche } from "@/chantiers/aujourdhui";
import { lirePage, LIGNES_MAX } from "@/chantiers/lecture";
import { getEntreprisesActives } from "@/companies/choix-serveur";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { annulerGesteTri, type OptionsGeste } from "@/triage/gestes";
import { keepProject, type TriageResult } from "../(coque)/tri/actions";
import { lireAnnonce, type Annonce } from "./reprise";
import { remettreAvec, type ApresReprise } from "./reprise-serveur";

// Gestes de la nouvelle interface qui manquent aux actions du Tri (tri/actions.ts : keepProject, discardProject,
// snoozeProject, undoDecision, decideLiasse, appelées telles quelles, toutes par les fonctions de la base) : garder d'un appui,
// lire un groupe à mettre de côté pour l'entreprise affichée et annuler sa mise de côté, remettre un chantier à trier.

/**
 * L'entreprise affichée par l'écran (choix de l'appareil, ou ?entreprise= de la liste), vérifiée ici : null pour toutes, sinon
 * une entreprise active. Une valeur inconnue est refusée (jamais remplacée en silence par toutes).
 */
async function entrepriseVerifiee(entreprise: string | null): Promise<{ ok: true; id: string | null } | { ok: false }> {
  if (entreprise === null) return { ok: true, id: null };
  if (typeof entreprise !== "string" || !UUID_RE.test(entreprise)) return { ok: false };
  const actives = await getEntreprisesActives();
  const id = entreprise.toLowerCase();
  return actives.some((e) => e.id.toLowerCase() === id) ? { ok: true, id } : { ok: false };
}

/** Même borne que decideLiasse (et decide_liasse) : 300 chantiers par geste. */
const MAX_GROUPE = 300;

/**
 * « Garder » d'un appui, pour les entreprises que l'écran a retenues (regle.ts : l'entreprise choisie en haut seule, sinon
 * celles que la base coche d'office, ou celles choisies dans « Changer »), puis keepProject : une décision par entreprise, et
 * une lettre par entreprise pour une mise à l'enquête. Rend les entreprises gardées et ce qui suit (suite), pour le message.
 */
export async function garderChantier(projectId: string, entreprises: string[], options?: OptionsGeste): Promise<TriageResult> {
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Projet introuvable." };
  const ids = Array.isArray(entreprises) ? [...new Set(entreprises.map(String))].filter((id) => UUID_RE.test(id)) : [];
  if (ids.length === 0) return { error: "Aucune entreprise n'est cochée : choisissez pour qui le garder." };
  // options : ce que l'écran dit (sansEcraser, vue), passé tel quel ; absent, le geste n'écrase rien (OptionsGeste).
  return keepProject(projectId, ids, options);
}

/**
 * « Annuler » juste après une mise de côté en bloc (nouvelle interface) : le visa est défait en entier par la base
 * (tri_annuler_geste), sur chacun de ses chantiers ; ce qui a été retrié depuis reste. n : chantiers revenus à trier.
 */
export async function annulerMiseDeCote(liasse: string): Promise<{ error?: string; n?: number }> {
  if (typeof liasse !== "string" || !UUID_RE.test(liasse)) return { error: "Mise de côté introuvable." };
  const { supabase } = await requireUser();
  const r = await annulerGesteTri(supabase, liasse);
  if (!r.ok) return { error: r.code === "P0002" ? "Déjà annulé." : r.error };
  for (const path of ["/tri", "/", "/projets", "/a-valider", "/agenda", "/chantiers"]) revalidatePath(path);
  return { n: r.chantiers.length };
}

export type ChantierDuGroupe = {
  projectId: string;
  commune: string | null;
  /** Titre court (titreAffiche), sinon le titre. */
  titre: string | null;
  canton: string | null;
  sorte: string;
  taille: "petit" | "moyen" | "grand" | null;
  /** Nombre de logements, quand la base le sait sûrement. */
  logements: number | null;
};

/**
 * Les chantiers d'un groupe à mettre de côté en bloc, pour l'entreprise que l'écran affiche : la liste « en_bloc » de
 * chantiers_page (une lecture, son propre nombre), filtrée sur le groupe que la base a mis dans chaque ligne. Le panneau montre
 * ce nombre-là et décide sur ces chantiers-là ; decide_liasse ne vise que ceux qui sont encore dans le groupe.
 */
export async function lireGroupe(
  groupe: "autre_metier" | "sans_contact",
  entreprise: string | null,
): Promise<{ error?: string; total?: number; chantiers?: ChantierDuGroupe[] }> {
  if (groupe !== "autre_metier" && groupe !== "sans_contact") return { error: "Groupe inconnu." };
  const [{ supabase }, choisie] = await Promise.all([requireUser(), entrepriseVerifiee(entreprise)]);
  if (!choisie.ok) return { error: "Entreprise inconnue : rechargez la page." };
  try {
    // La même lecture que la page qui annonce le nombre : celle de l'entreprise affichée (ou de toutes).
    const page = await lirePage(supabase, { entreprises: choisie.id ? [choisie.id] : null, liste: "en_bloc", limite: LIGNES_MAX });
    const lignes = page.lignes.filter((l) => l.groupe === groupe && l.projectId);
    return {
      total: lignes.length,
      chantiers: lignes
        .slice(0, MAX_GROUPE)
        // Dans l'ordre de la base : les plus pertinents, puis les plus gros, d'abord.
        .map((l) => ({ projectId: l.projectId!, commune: l.commune, titre: titreAffiche(l), canton: l.canton, sorte: l.sorte, taille: l.taille, logements: l.logements })),
    };
  } catch (error) {
    console.error("Aujourd'hui : lecture du groupe", error);
    return { error: "Lecture impossible : réessayez." };
  }
}

/**
 * « Remettre à trier » (nouvelle interface) : défait la décision que l'écran montrait et supprime les lettres et les offres
 * jamais envoyées qu'il annonçait, tout ou rien (reprise.ts, reprise-serveur.ts). Refusé si quelqu'un a retrié entre-temps, si
 * le chantier a changé depuis l'affichage (une lettre ou une offre en plus, en moins ou modifiée), s'il n'y a pas de décision,
 * ou si quelque chose est parti ou engagé. Rend la liste où le chantier se trouve maintenant, relue sur le serveur pour
 * l'entreprise affichée : l'écran le dit tel quel, jamais « Nouveau » d'office. Pas d'« Annuler » : la décision défaite n'est
 * jamais reconstruite à partir de valeurs venues du navigateur. Les décisions se défont par la base (tri_annuler_geste), pour
 * la portée que l'écran a montrée (une entreprise, ou tout le groupe).
 */
export async function remettreATrier(projectId: string, annonce: Annonce, entreprise: string | null): Promise<ApresReprise> {
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Chantier introuvable." };
  const lue = lireAnnonce(annonce);
  if (!lue) return { error: "Décision introuvable : rechargez la page." };
  // La portée lue pour l'écran (annonce.pour) : une entreprise active, ou tout le groupe.
  const [{ supabase }, choisie, portee] = await Promise.all([requireUser(), entrepriseVerifiee(entreprise), entrepriseVerifiee(lue.pour)]);
  if (!choisie.ok || !portee.ok) return { error: "Entreprise inconnue : rechargez la page." };
  return remettreAvec(supabase, projectId, { ...lue, pour: portee.id }, choisie.id, revaliderChantier);
}

function revaliderChantier(projectId: string) {
  for (const path of ["/", "/chantiers", `/chantiers/${projectId}`, "/tri", "/projets", `/projets/${projectId}`, "/a-valider", "/agenda"]) revalidatePath(path);
}
