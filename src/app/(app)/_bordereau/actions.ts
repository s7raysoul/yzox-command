"use server";

import { revalidatePath } from "next/cache";
import { ajouterUneSerie } from "@/estimates/ajout-serie";
import { apercuDuChiffrage, choisirEtChiffrer, compteRenduDuChiffrage, confirmerUneFeuille, relancerUnChiffrage, type ApercuLu, type EtatDuBordereau } from "@/estimates/bordereau-serveur";
import type { ReponseFeuille } from "@/estimates/apercu";
import type { BordereauRempli } from "@/estimates/remplir";
import { startJob } from "@/jobs/run";
import { requireUser } from "@/lib/auth";
import { refusHorsEquipe } from "@/lib/equipe";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";

// Les gestes du bordereau pour l'écran de l'offre (lot 4). Mêmes droits que l'équipe : le chiffrage et la série sont lus avec la
// session ; le chantier et l'entreprise sont vérifiés côté serveur ; la confirmation est relue dans la base à chaque fois.


/** L'offre de l'entreprise (son chiffrage, ses séries) et la page du chantier. */
function revaliderLOffre(projectId: string, companyId: string) {
  revalidatePath(`/chantiers/${projectId}/offre/${companyId}`);
  revalidatePath(`/chantiers/${projectId}`);
}

/**
 * Choisir la série de prix à chiffrer pour une entreprise (chaque entreprise choisit la sienne : un appel d'offres à plusieurs
 * lots), puis lancer le chiffrage de cette entreprise seulement.
 */
export async function choisirSerie(projectId: string, serieId: string, companyId: string): Promise<{ error?: string; message?: string }> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(projectId) || !UUID_RE.test(serieId)) return { error: "Série introuvable : rechargez la page." };
  if (typeof companyId !== "string" || !UUID_RE.test(companyId)) return { error: "Entreprise introuvable : rechargez la page." };
  const r = await choisirEtChiffrer(supabase, createAdminClient(), { projectId, serieId, companyId, lancer: (p) => startJob("estimate", p, user.id) });
  revaliderLOffre(projectId, companyId);
  return r;
}

/**
 * « Garder celle-ci » : l'entreprise garde la série déjà chiffrée quand une plus récente est arrivée. Rien ne se relance ; la
 * réponse est « Série gardée : vos prix restent. ».
 */
export async function garderCelleCi(projectId: string, serieId: string, companyId: string): Promise<{ error?: string; message?: string }> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(projectId) || !UUID_RE.test(serieId)) return { error: "Série introuvable : rechargez la page." };
  if (typeof companyId !== "string" || !UUID_RE.test(companyId)) return { error: "Entreprise introuvable : rechargez la page." };
  const r = await choisirEtChiffrer(supabase, createAdminClient(), { projectId, serieId, companyId, lancer: (p) => startJob("estimate", p, user.id), garder: true });
  revaliderLOffre(projectId, companyId);
  return r;
}

/**
 * « Ajouter une autre série » depuis l'offre : le fichier déposé (`<chantier>/chiffrage/<uuid>/<nom>`, comme pour startEstimate)
 * est gardé pour le chantier, sans devenir le choix de l'entreprise ni lancer de chiffrage. Il devient « la plus récente » ;
 * l'écran propose ensuite « Chiffrer celle-ci » (choisirSerie avec serieId) ou « Garder celle-ci » (choisirSerie avec la série
 * déjà chiffrée).
 */
export async function ajouterSerie(projectId: string, companyId: string, path: string): Promise<{ error: string } | { serieId: string; nouvelle: boolean; message: string }> {
  const { supabase, user } = await requireUser();
  // Tout ce qui suit passe par la clé de service : un compte hors de l'équipe s'arrête ici.
  const refus = await refusHorsEquipe(supabase, user.id);
  if (refus) return { error: refus };
  if (typeof projectId !== "string" || typeof companyId !== "string" || typeof path !== "string") return { error: "Fichier invalide : déposez-le à nouveau." };
  const r = await ajouterUneSerie(createAdminClient(), { projectId, companyId, path, par: user.id });
  if (!("error" in r)) revaliderLOffre(projectId, companyId);
  return r;
}

/**
 * « Relancer le chiffrage » d'une entreprise sur la série retenue : relance pour de bon, même après un échec. Refus en clair :
 * offre déposée, délai d'offre passé, chiffrage déjà en cours, bibliothèque de prix vide.
 */
export async function relancerLeChiffrage(projectId: string, companyId: string): Promise<{ error?: string; message?: string }> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(projectId) || !UUID_RE.test(companyId)) return { error: "Offre introuvable : rechargez la page." };
  const r = await relancerUnChiffrage(supabase, createAdminClient(), { projectId, companyId, lancer: (p) => startJob("estimate", p, user.id) });
  revaliderLOffre(projectId, companyId);
  return r;
}

/**
 * L'aperçu du bordereau d'un chiffrage, feuille par feuille, avec ce qui est déjà confirmé ; et, à part (prevision), ce qui ira
 * dans chaque case montrée et le compte des cases par feuille.
 */
export async function lireApercuDuBordereau(estimateId: string): Promise<ApercuLu | { error: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(estimateId)) return { error: "Chiffrage introuvable : rechargez la page." };
  return apercuDuChiffrage(supabase, createAdminClient(), estimateId);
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
  const r = await confirmerUneFeuille(supabase, estimateId, { rang: feuille, reponse, empreinteVue, par: user.id, admin: createAdminClient() });
  return r;
}

/**
 * Le compte rendu du remplissage (ce qui sera écrit, laissé vide, déjà rempli), pour l'écran, sans le fichier ; lu : la date
 * du chiffrage, à passer à la route du fichier (/api/estimations/<id>/bordereau?lu=…).
 */
export async function lireCompteRenduDuBordereau(estimateId: string): Promise<{ error: string } | (Omit<BordereauRempli, "fichier"> & { lu: string; chiffrage: EtatDuBordereau; avertissements: string[]; avertissement: string | null })> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(estimateId)) return { error: "Chiffrage introuvable : rechargez la page." };
  return compteRenduDuChiffrage(supabase, createAdminClient(), estimateId);
}
