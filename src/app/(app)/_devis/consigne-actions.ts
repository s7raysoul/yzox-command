"use server";

import { revalidatePath } from "next/cache";
import { startJob } from "@/jobs/run";
import { requireUser } from "@/lib/auth";
import { IA_PAS_BRANCHEE } from "@/lib/ia";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  annulerUneProposition,
  appliquerUneProposition,
  defaireUneProposition,
  demanderUneProposition,
  lireLaConsigneDuDevis,
  type EtatConsigne,
} from "@/quotes/consigne-serveur";
import { lienDuDevis } from "@/quotes/lien-du-devis";

// Une consigne pour tout le devis (demande du patron du 25.11.2026) : l'IA propose, le patron applique. Les actions ne font
// qu'ajouter la session et le rafraîchissement des pages à src/quotes/consigne-serveur.ts. Une proposition se prépare en tâche
// de fond (l'IA peut écrire plusieurs milliers de jetons, plus que les 26 secondes d'une action chez l'hébergeur) : l'écran
// relit lireLaConsigne jusqu'à ce qu'elle ne soit plus « en_cours ».

export type { EtatConsigne };

/** Comme ResultatDevis (actions.ts) ; `version` : celle écrite par « Appliquer » ou « Revenir en arrière ». */
export type ResultatConsigne = { error?: string; message?: string; aConfirmer?: boolean; version?: number; jobId?: string };

function rafraichir(quoteId: string) {
  revalidatePath("/");
  revalidatePath("/chantiers");
  revalidatePath(lienDuDevis(quoteId));
}

/**
 * « Donner la consigne » : `version` est celle que l'écran a lue ; `consigne`, le texte tapé ou dicté (2 000 caractères au
 * plus) ; `suiteDe`, la tâche dont l'IA a posé une question, quand la consigne y répond. Rend `jobId` ; rien n'est écrit dans
 * le devis.
 */
export async function donnerUneConsigne(quoteId: string, input: { version: number; consigne: string; suiteDe?: string | null }): Promise<ResultatConsigne> {
  const { supabase, user } = await requireUser();
  if (!process.env.ANTHROPIC_API_KEY) return { error: IA_PAS_BRANCHEE };
  const r = await demanderUneProposition(supabase, user.id, String(quoteId), input ?? { version: NaN, consigne: "" }, (charge) => startJob("quote", charge, user.id));
  return "error" in r ? { error: r.error } : { jobId: r.jobId, message: r.message };
}

/** Où en est la dernière consigne du devis (l'écran la relit pendant la préparation). Deux lectures de tables, aucune fonction. */
export async function lireLaConsigne(quoteId: string): Promise<{ error?: string; consigne?: EtatConsigne }> {
  const { supabase } = await requireUser();
  const r = await lireLaConsigneDuDevis(supabase, String(quoteId));
  return "error" in r ? { error: r.error } : { consigne: r };
}

/** « Appliquer » la proposition `jobId` ; devis chez le client : rappeler avec `confirmeCorrection: true` après l'avertissement. */
export async function appliquerLaProposition(quoteId: string, input: { jobId: string; confirmeCorrection?: boolean }): Promise<ResultatConsigne> {
  const { supabase } = await requireUser();
  const r = await appliquerUneProposition(supabase, createAdminClient(), String(quoteId), input ?? { jobId: "" });
  if ("error" in r) return r.aConfirmer ? { error: r.error, aConfirmer: true } : { error: r.error };
  rafraichir(String(quoteId));
  return { message: r.message, version: r.version };
}

/** « Annuler » : la proposition est jetée (aussi pendant sa préparation) ; le devis ne change pas. */
export async function annulerLaProposition(quoteId: string, input: { jobId: string }): Promise<ResultatConsigne> {
  const { supabase } = await requireUser();
  const r = await annulerUneProposition(supabase, createAdminClient(), String(quoteId), input ?? { jobId: "" });
  return "error" in r ? { error: r.error } : { message: r.message };
}

/** « Revenir en arrière » après « Appliquer » : les postes d'avant la consigne, si rien n'a changé depuis dans le devis. */
export async function revenirAvantLaConsigne(quoteId: string, input: { jobId: string; confirmeCorrection?: boolean }): Promise<ResultatConsigne> {
  const { supabase } = await requireUser();
  const r = await defaireUneProposition(supabase, createAdminClient(), String(quoteId), input ?? { jobId: "" });
  if ("error" in r) return r.aConfirmer ? { error: r.error, aConfirmer: true } : { error: r.error };
  rafraichir(String(quoteId));
  return { message: r.message, version: r.version };
}
