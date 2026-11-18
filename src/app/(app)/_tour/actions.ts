"use server";

import { revalidatePath } from "next/cache";
import { getEntreprisesActives } from "@/companies/choix-serveur";
import { ecarterLesMalNotes, lireTourDuJour, TOUR_DECALAGE_MAX, TOUR_JOURS_DEFAUT, type LigneDuTour } from "@/chantiers/lecture-tour";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { annulerLeGroupe, LIGNES_DU_TOUR, type AnnulationGroupee } from "./tour-du-jour";
import { pourLeJournal } from "@/lib/journal";

// « Faire le tour » (lot 6) : l'écart en bloc de la carte groupée (les chantiers pressés notés 2 ou moins) et son « Annuler »,
// par les fonctions de la base (tri_ecarter_mal_notes, tri_annuler_gestes ; lecture-tour.ts). La base écarte exactement la
// carte lue (son nombre et son empreinte) ; une carte périmée est refusée et rien n'est écrit.

function revalider() {
  for (const p of ["/", "/tour", "/chantiers"]) revalidatePath(p);
}

/** L'entreprise de l'écran (null : toutes), vérifiée : une entreprise active, jamais remplacée en silence par toutes. */
async function choixVerifie(entreprise: string | null): Promise<string[] | null | false> {
  if (entreprise === null) return null;
  if (typeof entreprise !== "string" || !UUID_RE.test(entreprise)) return false;
  const actives = await getEntreprisesActives();
  return actives.some((e) => e.id.toLowerCase() === entreprise.toLowerCase()) ? [entreprise] : false;
}

/** « Oui, les écarter » : la carte groupée lue (son nombre, son empreinte), pour l'entreprise de l'écran ou toutes. */
export async function ecarterMalNotesAction(
  entreprise: string | null,
  total: number,
  empreinte: string,
): Promise<{ n: number; gestes: string[] } | { error: string; perimee: boolean }> {
  const { supabase } = await requireUser();
  const choix = await choixVerifie(entreprise);
  if (choix === false) return { error: "Entreprise inconnue : rechargez la page.", perimee: false };
  if (!Number.isInteger(total) || total <= 0 || typeof empreinte !== "string" || !empreinte) return { error: "Carte illisible : rechargez la page.", perimee: true };
  // La même fenêtre que la lecture de la carte (TOUR_JOURS_DEFAUT) : sinon l'empreinte ne correspond plus.
  const r = await ecarterLesMalNotes(supabase, { entreprises: choix, jours: TOUR_JOURS_DEFAUT, malNotes: { total, empreinte } });
  if (!("error" in r)) revalider();
  return r;
}

/** « Annuler » de l'écart groupé : tous les gestes en une écriture ; avec les chantiers rendus à trier (la fin les compte). */
export async function annulerEcartsAction(gestes: string[]): Promise<AnnulationGroupee | { error: string }> {
  const { supabase } = await requireUser();
  const propres = Array.isArray(gestes) ? gestes.filter((g) => typeof g === "string" && UUID_RE.test(g)) : [];
  if (propres.length === 0 || propres.length !== (gestes?.length ?? 0)) return { error: "Annulation impossible : rechargez la page." };
  const r = await annulerLeGroupe(supabase, propres);
  if (!("error" in r)) revalider();
  return r;
}

/**
 * La suite du tour (second passage au navigateur, lot 6) : quand toutes les cartes lues à l'ouverture ont été passées
 * aujourd'hui, les bons suivants, dans l'ordre de la base, à partir du rang donné. Lecture seule. Sans elle, l'écran disait
 * « Rien de pressé aujourd'hui » alors que 94 chantiers pressaient encore.
 */
export async function lireSuiteDuTourAction(entreprise: string | null, decalage: number): Promise<{ lignes: LigneDuTour[] } | { error: string }> {
  const { supabase } = await requireUser();
  const choix = await choixVerifie(entreprise);
  if (choix === false) return { error: "Entreprise inconnue : rechargez la page." };
  if (!Number.isInteger(decalage) || decalage < 0 || decalage > TOUR_DECALAGE_MAX) return { error: "Lecture impossible : rechargez la page." };
  try {
    const lu = await lireTourDuJour(supabase, { entreprises: choix, jours: TOUR_JOURS_DEFAUT, limite: LIGNES_DU_TOUR, decalage, limiteMalNotes: 0 });
    return { lignes: lu.lignes };
  } catch (error) {
    console.error("Faire le tour : la suite", pourLeJournal(error));
    return { error: "La suite du tour n'a pas pu être lue." };
  }
}
