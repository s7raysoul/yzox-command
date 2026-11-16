"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import { copierDevis } from "@/quotes/copie";
import { avecPrix, corrigerLesPostes, enOption, sansLePoste } from "@/quotes/postes";
import { resolveQuoteSite } from "@/quotes/site";

// Actions serveur du devis pour les écrans v4 (lot 5). Chacune relit le devis avec la session de l'équipe et rend
// { error } ou { message } ; aucune ne redirige. Les anciens écrans gardent leurs actions (entreprises/[id]/devis/actions.ts).

export type ResultatDevis = { error?: string; message?: string };

function rafraichir(companyId: string | undefined, quoteId: string) {
  if (companyId) {
    revalidatePath(`/entreprises/${companyId}/devis/${quoteId}`);
    revalidatePath(`/entreprises/${companyId}/devis`);
  }
  revalidatePath("/");
  revalidatePath("/chantiers");
}

/** Poste sans prix, première issue : donner son prix. `poste` : rang du poste dans le devis ; `version` : celle de l'écran. */
export async function donnerLePrix(quoteId: string, input: { version: number; poste: number; prix: string }): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(String(quoteId))) return { error: "Devis introuvable." };
  const r = await corrigerLesPostes(supabase, quoteId, input?.version, (positions) => avecPrix(positions, input?.poste, input?.prix));
  if (!r.error) rafraichir(r.companyId, quoteId);
  return { error: r.error, message: r.message };
}

/** Poste sans prix, deuxième issue : le retirer du devis. */
export async function retirerLePoste(quoteId: string, input: { version: number; poste: number }): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(String(quoteId))) return { error: "Devis introuvable." };
  const r = await corrigerLesPostes(supabase, quoteId, input?.version, (positions) => sansLePoste(positions, input?.poste));
  if (!r.error) rafraichir(r.companyId, quoteId);
  return { error: r.error, message: r.message };
}

/** Poste sans prix, troisième issue : en faire une option, au choix du client ; une option est toujours chiffrée (`prix`). */
export async function faireUneOption(quoteId: string, input: { version: number; poste: number; prix?: string }): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(String(quoteId))) return { error: "Devis introuvable." };
  const r = await corrigerLesPostes(supabase, quoteId, input?.version, (positions) => enOption(positions, input?.poste, input?.prix));
  if (!r.error) rafraichir(r.companyId, quoteId);
  return { error: r.error, message: r.message };
}

/**
 * « En faire une copie » : le moyen de corriger un devis signé (le client signe la copie), ou de repartir d'un devis existant.
 * Même contenu et même titre, numéro neuf, sans envoi ni signature, lien avec l'original (quotes.copied_from). Rend le devis
 * créé et son entreprise ; l'écran l'ouvre.
 */
export async function copierLeDevis(quoteId: string): Promise<ResultatDevis & { quoteId?: string; companyId?: string }> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(String(quoteId))) return { error: "Devis introuvable." };
  const admin = createAdminClient();
  const copie = await copierDevis(supabase, admin, user.id, quoteId);
  if ("error" in copie) return { error: copie.error };
  if (copie.aLocaliser) after(() => resolveQuoteSite(admin, copie.quoteId));
  rafraichir(copie.companyId, copie.quoteId);
  if (copie.projectId) revalidatePath(`/chantiers/${copie.projectId}`);
  return { message: "Copie créée : corrigez-la, puis envoyez-la au client pour qu'il la signe.", quoteId: copie.quoteId, companyId: copie.companyId };
}
