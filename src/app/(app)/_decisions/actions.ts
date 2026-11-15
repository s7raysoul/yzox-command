"use server";

import { revalidatePath } from "next/cache";
import { titreAffiche } from "@/chantiers/aujourdhui";
import { lireChantier, lirePage, LIGNES_MAX } from "@/chantiers/lecture";
import type { Liste } from "@/chantiers/rail";
import { getEntreprisesActives } from "@/companies/choix-serveur";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { keepProject, type TriageResult } from "../(coque)/tri/actions";
import { appliquerReprise, bilanReprise, BROUILLONS_SUPPRIMABLES, decisionARemettre, lireAnnonce, MESSAGES_SUPPRIMABLES, type Annonce } from "./reprise";
import { lireLignesReprise } from "./reprise-lecture";

// Gestes de la nouvelle interface qui manquent aux actions du Tri (tri/actions.ts : keepProject, discardProject,
// snoozeProject, undoDecision, decideLiasse, undoLiasse, appelées telles quelles) : garder d'un appui, lire un groupe à mettre
// de côté pour l'entreprise affichée, remettre un chantier à trier.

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
 * « Garder » d'un appui : la décision vaut pour tout le chantier, donc pour les entreprises que la base coche d'office
 * (entreprisesChantier.cochee : actives, pertinentes, dont c'est le lot, qui n'ont pas déjà écrit) ou choisies dans « Changer »,
 * puis keepProject tel quel. Rend les entreprises gardées, pour le message.
 */
export async function garderChantier(projectId: string, entreprises: string[]): Promise<TriageResult & { entreprises?: string[] }> {
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Projet introuvable." };
  const ids = Array.isArray(entreprises) ? [...new Set(entreprises.map(String))].filter((id) => UUID_RE.test(id)) : [];
  if (ids.length === 0) return { error: "Aucune entreprise n'est cochée : choisissez pour qui le garder." };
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
 * Où est le chantier après une remise à trier : la liste relue (étape ou état hors du rail), ou null s'il n'est plus sur aucune.
 * annulable : la décision d'avant, quand rien d'autre n'a été supprimé (« Annuler » la remet telle quelle, raison, note et
 * date de report comprises).
 */
export type ApresReprise = { error: string } | { liste: Liste | null; relu: boolean; annulable: Record<string, unknown> | null };

/** Client de la base de l'utilisateur, tel que requireUser le rend (le test en passe un faux). */
type ClientBase = Awaited<ReturnType<typeof requireUser>>["supabase"];

/**
 * « Remettre à trier » (nouvelle interface) : défait la décision que l'écran montrait et supprime les lettres et les offres
 * jamais envoyées qu'il annonçait, tout ou rien (reprise.ts). Refusé si quelqu'un a retrié entre-temps, si le chantier a
 * changé depuis l'affichage (une lettre ou une offre en plus, en moins ou modifiée), s'il n'y a pas de décision, ou si quelque
 * chose est parti ou engagé. Rend la liste où le chantier se trouve maintenant, relue sur le serveur pour l'entreprise
 * affichée : l'écran le dit tel quel, jamais « Nouveau » d'office.
 */
export async function remettreATrier(projectId: string, annonce: Annonce, entreprise: string | null): Promise<ApresReprise> {
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Chantier introuvable." };
  const lue = lireAnnonce(annonce);
  if (!lue) return { error: "Décision introuvable : rechargez la page." };
  const [{ supabase }, choisie] = await Promise.all([requireUser(), entrepriseVerifiee(entreprise)]);
  if (!choisie.ok) return { error: "Entreprise inconnue : rechargez la page." };
  return remettreAvec(supabase, projectId, lue, choisie.id, revaliderChantier);
}

/** Le cœur de remettreATrier, avec le client donné (testé avec un faux client : src/app/(app)/_decisions/actions.test.ts). */
export async function remettreAvec(
  supabase: ClientBase,
  projectId: string,
  annonce: Annonce,
  entreprise: string | null,
  revalider: (projectId: string) => void,
): Promise<ApresReprise> {
  let lue;
  try {
    lue = (await lireLignesReprise(supabase, [projectId])).get(projectId)!;
  } catch (error) {
    console.error("Remettre à trier : lecture", error);
    return { error: "Lecture impossible : réessayez." };
  }
  const bilan = bilanReprise(lue.lignes, annonce);
  if (!bilan.ok) {
    // Refus : la page se relit, pour que l'écran dise ce que la base dit (le bouton disparaît s'il n'a plus lieu d'être).
    revalider(projectId);
    return { error: bilan.message };
  }
  const { copies } = lue;
  const issue = await appliquerReprise(
    {
      supprimerDecision: async () => {
        const { data, error } = await supabase.from("project_triage").delete().eq("project_id", projectId).eq("decided_at", bilan.decidedAt).select("project_id");
        return { n: data?.length ?? 0, erreur: Boolean(error) };
      },
      // Seulement les lignes annoncées, seulement dans les statuts que le bilan accepte, et comptées : une lettre partie ou
      // passée « à imprimer » entre la lecture et la suppression n'est pas supprimée, et le compte faux arrête tout.
      supprimerMessages: async () => {
        const { data, error } = await supabase
          .from("project_contacts")
          .delete()
          .in("id", bilan.messages)
          .eq("project_id", projectId)
          .is("sent_at", null)
          .in("status", [...MESSAGES_SUPPRIMABLES])
          .select("id");
        return { n: data?.length ?? 0, erreur: Boolean(error) };
      },
      supprimerBrouillons: async () => {
        const { data, error } = await supabase
          .from("offer_drafts")
          .delete()
          .in("id", bilan.brouillons)
          .eq("project_id", projectId)
          .is("sent_at", null)
          .in("status", [...BROUILLONS_SUPPRIMABLES])
          .select("id");
        return { n: data?.length ?? 0, erreur: Boolean(error) };
      },
      // Remise sans écraser : une ligne encore là (pas supprimée, ou décidée entre-temps par quelqu'un) reste telle quelle.
      remettre: async ({ decision, messages, brouillons }) => {
        const erreurs: unknown[] = [];
        // Les messages d'abord : les brouillons d'un message commun y renvoient (contact_id).
        if (messages && copies.messages.length > 0) erreurs.push((await supabase.from("project_contacts").upsert(copies.messages as never, { onConflict: "id", ignoreDuplicates: true })).error);
        if (brouillons && copies.brouillons.length > 0) erreurs.push((await supabase.from("offer_drafts").upsert(copies.brouillons as never, { onConflict: "id", ignoreDuplicates: true })).error);
        if (decision && copies.decision) erreurs.push((await supabase.from("project_triage").upsert(copies.decision as never, { onConflict: "project_id", ignoreDuplicates: true })).error);
        return { erreur: erreurs.some(Boolean) };
      },
    },
    { messages: bilan.messages.length, brouillons: bilan.brouillons.length },
  );
  revalider(projectId);
  if (!issue.ok) return { error: issue.message };
  // « Annuler » n'est offert que si seule la décision a été défaite (rien de supprimé à recréer).
  const annulable = bilan.messages.length === 0 && bilan.brouillons.length === 0 ? decisionARemettre(copies.decision, projectId) : null;
  try {
    const apres = await lireChantier(supabase, projectId, entreprise ? [entreprise] : null);
    return { liste: apres?.liste ?? null, relu: true, annulable };
  } catch {
    // Écrit, mais la relecture a manqué : la page se relit d'elle-même ; on ne devine pas la liste.
    return { liste: null, relu: false, annulable };
  }
}

/**
 * « Annuler » juste après une remise à trier sans suppression : remet la décision d'avant telle quelle (raison, note, date de
 * report, mise de côté comprises). Refusé si une décision a été prise entre-temps (elle reste).
 */
export async function annulerRemise(projectId: string, decision: unknown): Promise<{ error?: string }> {
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Chantier introuvable." };
  const ligne = decisionARemettre(decision, projectId);
  if (!ligne) return { error: "Décision introuvable." };
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("project_triage").upsert(ligne as never, { onConflict: "project_id", ignoreDuplicates: true }).select("project_id");
  revaliderChantier(projectId);
  if (error) return { error: "réessayez." };
  if (!data || data.length === 0) return { error: "une décision a été prise entre-temps : elle reste." };
  return {};
}

function revaliderChantier(projectId: string) {
  for (const path of ["/", "/chantiers", `/chantiers/${projectId}`, "/tri", "/projets", `/projets/${projectId}`, "/a-valider", "/agenda"]) revalidatePath(path);
}
