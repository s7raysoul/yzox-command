"use server";

import { revalidatePath } from "next/cache";
import { titreAffiche } from "@/chantiers/aujourdhui";
import { lirePage, LIGNES_MAX } from "@/chantiers/lecture";
import { getEntreprisesActives } from "@/companies/choix-serveur";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { keepProject, type TriageResult } from "../(coque)/tri/actions";
import { lireAnnonce, type Annonce } from "./reprise";
import { remettreAvec, type ApresReprise } from "./reprise-serveur";
import { suiteDuDestinataire, type SuiteGarde } from "./suite-garde";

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
export async function garderChantier(projectId: string, entreprises: string[]): Promise<TriageResult & { entreprises?: string[]; suite?: SuiteGarde | null }> {
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Projet introuvable." };
  const ids = Array.isArray(entreprises) ? [...new Set(entreprises.map(String))].filter((id) => UUID_RE.test(id)) : [];
  if (ids.length === 0) return { error: "Aucune entreprise n'est cochée : choisissez pour qui le garder." };
  const resultat = await keepProject(projectId, ids);
  if (resultat.error) return resultat;
  return { ...resultat, entreprises: ids, suite: await suiteDeGarde(resultat) };
}

/**
 * Ce qui se passe vraiment après « Garder » (B5), pour le dire dans le message : l'offre à préparer (appel d'offres) ; la
 * lettre qui se prépare, à l'architecte, au requérant ou au propriétaire (pas d'architecte connu), ou sans personne à qui
 * l'envoyer ; la lettre commune qui existait déjà ; les entreprises qui ont déjà écrit ; la rédaction qui n'a pas pu démarrer.
 */
async function suiteDeGarde(r: TriageResult): Promise<SuiteGarde | null> {
  if (r.tender) return "offre";
  if (!r.contact) return "deja_ecrit";
  if (r.contact.status === "erreur") return "echec";
  if (!r.undo?.createdContactId) return "existe";
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("project_contacts").select("recipient_kind, channel, projects(architect)").eq("id", r.contact.id).maybeSingle();
  // Lecture impossible : on ne dit rien de plus que « gardé » (jamais « on ne sait pas à qui l'envoyer »).
  if (error || !data) return null;
  return suiteDuDestinataire({ kind: data.recipient_kind, channel: data.channel, architecte: (data.projects as { architect: string | null } | null)?.architect ?? null });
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
 * jamais reconstruite à partir de valeurs venues du navigateur (lot 11 : une fonction SQL gardera la copie côté serveur).
 */
export async function remettreATrier(projectId: string, annonce: Annonce, entreprise: string | null): Promise<ApresReprise> {
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Chantier introuvable." };
  const lue = lireAnnonce(annonce);
  if (!lue) return { error: "Décision introuvable : rechargez la page." };
  const [{ supabase }, choisie] = await Promise.all([requireUser(), entrepriseVerifiee(entreprise)]);
  if (!choisie.ok) return { error: "Entreprise inconnue : rechargez la page." };
  return remettreAvec(supabase, projectId, lue, choisie.id, revaliderChantier);
}

function revaliderChantier(projectId: string) {
  for (const path of ["/", "/chantiers", `/chantiers/${projectId}`, "/tri", "/projets", `/projets/${projectId}`, "/a-valider", "/agenda"]) revalidatePath(path);
}
