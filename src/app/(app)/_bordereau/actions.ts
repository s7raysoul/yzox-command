"use server";

import { revalidatePath } from "next/cache";
import { compteRenduDuChiffrage, apercuDuChiffrage, confirmerUneFeuille, type ApercuLu } from "@/estimates/bordereau-serveur";
import type { ReponseFeuille } from "@/estimates/apercu";
import type { BordereauRempli } from "@/estimates/remplir";
import { chiffrerLesOffres, choisirLaSerie } from "@/estimates/series";
import { startJob } from "@/jobs/run";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";

// Les gestes du bordereau pour l'écran de l'offre (lot 4). Mêmes droits que l'équipe : le chiffrage et la série sont lus avec la
// session ; le chantier et l'entreprise sont vérifiés côté serveur ; la confirmation est relue dans la base à chaque fois.

/** Choisir la série de prix à chiffrer quand le dossier en a plusieurs, puis lancer le chiffrage des offres en préparation. */
export async function choisirSerie(projectId: string, serieId: string): Promise<{ error?: string; message?: string }> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(projectId) || !UUID_RE.test(serieId)) return { error: "Série introuvable : rechargez la page." };
  // Le chantier et la série, lus avec la session : l'équipe seulement.
  const { data: serie } = await supabase.from("dossier_series").select("id, project_id").eq("id", serieId).maybeSingle();
  if (!serie || serie.project_id !== projectId) return { error: "Série introuvable : rechargez la page." };
  const admin = createAdminClient();
  const choix = await choisirLaSerie(admin, projectId, serieId);
  if (choix.error) return { error: choix.error };
  const lancement = await chiffrerLesOffres(admin, projectId, (p) => startJob("estimate", p, user.id)).catch(() => null);
  revalidatePath(`/projets/${projectId}`);
  // « Série choisie. » seulement si ce qui devait partir est parti.
  if (!lancement) return { error: "Série choisie, mais le chiffrage n'a pas pu partir : relancez-le depuis la page de l'offre." };
  const { lances, aLaMain } = lancement;
  if (lances === 0 && aLaMain.length === 0) return { message: "Série choisie. Aucune offre en préparation n'est à chiffrer pour l'instant." };
  return {
    message: [
      lances > 0 ? `Série choisie : ${lances > 1 ? `${lances} chiffrages lancés` : "le chiffrage est lancé"}.` : "Série choisie.",
      aLaMain.length > 0 ? `${aLaMain.length} ${aLaMain.length > 1 ? "autres entreprises sont" : "autre entreprise est"} à chiffrer depuis la page de l'offre.` : null,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

/** L'aperçu du bordereau d'un chiffrage, feuille par feuille, avec ce qui est déjà confirmé. */
export async function lireApercuDuBordereau(estimateId: string): Promise<ApercuLu | { error: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(estimateId)) return { error: "Chiffrage introuvable : rechargez la page." };
  return apercuDuChiffrage(supabase, estimateId);
}

/**
 * « Oui, c'est la bonne colonne » / « Non, ce n'est pas ça » pour une feuille (son rang), pour l'aperçu lu (son empreinte).
 * Gardé avec le chiffrage : qui, quand. Rend les feuilles qui attendent encore une réponse.
 */
export async function confirmerFeuille(
  estimateId: string,
  feuille: number,
  reponse: ReponseFeuille,
  empreinteVue: string,
): Promise<{ error: string } | { reste: string[] }> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(estimateId)) return { error: "Chiffrage introuvable : rechargez la page." };
  const r = await confirmerUneFeuille(supabase, estimateId, { rang: feuille, reponse, empreinteVue, par: user.id });
  return r;
}

/** Le compte rendu du remplissage (ce qui sera écrit, laissé vide, déjà rempli), pour l'écran, sans fabriquer le fichier rendu. */
export async function lireCompteRenduDuBordereau(estimateId: string): Promise<{ error: string } | Omit<BordereauRempli, "fichier">> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(estimateId)) return { error: "Chiffrage introuvable : rechargez la page." };
  return compteRenduDuChiffrage(supabase, createAdminClient(), estimateId);
}
