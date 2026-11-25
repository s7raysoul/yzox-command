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
  ecarterUneReponse,
  lireLaConsigneDuDevis,
  type ChoixAAppliquer,
  type EtatConsigne,
} from "@/quotes/consigne-serveur";
import type { Intention, Portee } from "@/quotes/consigne";
import { doublureActive } from "@/quotes/consigne-doublure";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import { DEVIS_CHANGE } from "@/quotes/postes";

// Une consigne à l'IA sur un devis fait (demandes du patron du 25.11.2026) : tout le devis, un seul poste, ou des postes à
// ajouter. L'IA propose, le patron garde ou écarte chaque changement, puis applique. Les actions ne font
// qu'ajouter la session et le rafraîchissement des pages à src/quotes/consigne-serveur.ts. Une proposition se prépare en tâche
// de fond (l'IA peut écrire plusieurs milliers de jetons, plus que les 26 secondes d'une action chez l'hébergeur) : l'écran
// relit lireLaConsigne jusqu'à ce qu'elle ne soit plus « en_cours ».

export type { ChoixAAppliquer, EtatConsigne, Intention, Portee };

/**
 * Comme ResultatDevis (actions.ts) ; `version` : celle écrite par « Appliquer » ou « Revenir en arrière » ; `versionDepassee` :
 * la demande est refusée parce que l'écran n'a pas la dernière version du devis (rien n'est parti).
 */
export type ResultatConsigne = { error?: string; message?: string; aConfirmer?: boolean; version?: number; jobId?: string; versionDepassee?: boolean };

function rafraichir(quoteId: string) {
  revalidatePath("/");
  revalidatePath("/chantiers");
  revalidatePath(lienDuDevis(quoteId));
}

/**
 * « Donner la consigne » : `version` est celle que l'écran a lue ; `consigne`, le texte tapé ou dicté (2 000 caractères au
 * plus) ; `portee`, ce que la consigne peut changer (absente : tout le devis ; { sorte: "poste", rang } : seulement ce poste,
 * rang 0 pour le premier ; { sorte: "ajout" } : seulement des postes ajoutés, que l'écran n'envoie plus depuis le 25.11.2026) ;
 * `intention`, « ajout » depuis « Ajouter avec l'IA » (tout le devis, dit à l'IA comme simple indication) ; `suiteDe`, la
 * tâche dont l'IA a posé une question, quand la consigne y répond (elle garde la portée de la question) ; `reprise`, la tâche
 * refaite par « Refaire avec la même demande », « Réessayer » ou « Le faire sur tout le devis ». Rend `jobId` ; rien n'est
 * écrit dans le devis.
 */
export async function donnerUneConsigne(
  quoteId: string,
  input: { version: number; consigne: string; portee?: Portee | null; suiteDe?: string | null; reprise?: string | null; intention?: Intention | null },
): Promise<ResultatConsigne> {
  const { supabase, user } = await requireUser();
  // La doublure à réponses enregistrées (développement seulement, consigne-doublure.ts) se passe de la clé.
  if (!process.env.ANTHROPIC_API_KEY && !doublureActive()) return { error: IA_PAS_BRANCHEE };
  const r = await demanderUneProposition(supabase, user.id, String(quoteId), input ?? { version: NaN, consigne: "" }, (charge, id) => startJob("quote", charge, user.id, { id }), {
    admin: createAdminClient(),
  });
  // La version de l'écran est dépassée (le devis a été enregistré dans un autre onglet ou sur un autre appareil) : l'écran relit
  // le devis, puis relance la même demande sur la version à jour (consigne-etat.tsx), au lieu de redire « rechargez la page ».
  if ("error" in r) return r.error === DEVIS_CHANGE ? { error: r.error, versionDepassee: true } : { error: r.error };
  return { jobId: r.jobId, message: r.message };
}

/** Où en est la dernière consigne du devis (l'écran la relit pendant la préparation). Deux lectures de tables, aucune fonction. */
export async function lireLaConsigne(quoteId: string): Promise<{ error?: string; consigne?: EtatConsigne }> {
  const { supabase } = await requireUser();
  const r = await lireLaConsigneDuDevis(supabase, String(quoteId));
  return "error" in r ? { error: r.error } : { consigne: r };
}

/**
 * « Appliquer » la proposition `jobId` : les changements gardés (`gardes`, numéros dans proposition.changements ; absent :
 * tous), avec les quantités (`quantites`) et les prix (`prix`) donnés, rangés par numéro de changement. Devis chez le client :
 * rappeler avec `confirmeCorrection: true` après l'avertissement.
 */
export async function appliquerLaProposition(quoteId: string, input: ChoixAAppliquer): Promise<ResultatConsigne> {
  const { supabase } = await requireUser();
  const r = await appliquerUneProposition(supabase, createAdminClient(), String(quoteId), input ?? { jobId: "" });
  if ("error" in r) return r.aConfirmer ? { error: r.error, aConfirmer: true } : { error: r.error };
  rafraichir(String(quoteId));
  return { message: r.message, version: r.version };
}

/**
 * « Annuler » : la proposition est jetée (aussi pendant sa préparation) ; le devis ne change pas. Le message dit ce qui s'est
 * passé (IA arrêtée avant de commencer, ou demande abandonnée dont la réponse sera ignorée) : l'écran le montre tel quel.
 */
export async function annulerLaProposition(quoteId: string, input: { jobId: string }): Promise<ResultatConsigne> {
  const { supabase } = await requireUser();
  const r = await annulerUneProposition(supabase, createAdminClient(), String(quoteId), input ?? { jobId: "" });
  return "error" in r ? { error: r.error } : { message: r.message };
}

/** « Fermer » sur un échec ou « rien à changer » : la réponse est marquée vue, aucun appareil ne la remontre ; le devis ne change pas. */
export async function fermerLaReponse(quoteId: string, input: { jobId: string }): Promise<ResultatConsigne> {
  const { supabase } = await requireUser();
  const r = await ecarterUneReponse(supabase, createAdminClient(), String(quoteId), input ?? { jobId: "" });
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
