"use server";

import { revalidatePath } from "next/cache";
import { isAdmin, requireUser } from "@/lib/auth";
import { enregistrer, lire, verifier, type Contexte, type OptionsEnregistrement, type ResultatAdresse } from "@/quotes/adresse-actions";

// Adresse des devis d'une entreprise (carte de l'entreprise). Tout membre connecté lit l'état ; seuls les administrateurs
// enregistrent, retirent et vérifient (contrôle dans src/quotes/adresse-actions.ts). Formes des résultats : même fichier.

export type { AdresseDesDevis, OptionsEnregistrement, ResultatAdresse } from "@/quotes/adresse-actions";

async function contexte(): Promise<Contexte> {
  const { supabase, user } = await requireUser();
  return { supabase, estAdmin: await isAdmin(supabase, user.id) };
}

function revalider(companyId: string) {
  revalidatePath(`/carte-entreprise/${companyId}`);
  revalidatePath(`/entreprises/${companyId}`);
}

/** État de l'adresse des devis : pas de domaine, en attente, ou branché, avec la phrase à afficher et les droits. */
export async function lireAdresseDesDevis(companyId: string): Promise<ResultatAdresse> {
  return lire(await contexte(), companyId);
}

/**
 * Enregistre (ou retire, avec "") l'adresse des devis. Un `avertissement` revient sans rien écrire quand une confirmation
 * est nécessaire : rappeler avec `{ confirme: true }`. Administrateurs seulement.
 */
export async function enregistrerAdresseDesDevis(companyId: string, domaine: string, options?: OptionsEnregistrement): Promise<ResultatAdresse> {
  const { modifie, ...resultat } = await enregistrer(await contexte(), companyId, domaine, options);
  if (modifie) revalider(companyId);
  return resultat;
}

/** Vérifie que le domaine enregistré mène bien à ce site ; seule une réponse juste le branche. Administrateurs seulement. */
export async function verifierAdresseDesDevis(companyId: string): Promise<ResultatAdresse> {
  const { modifie, ...resultat } = await verifier(await contexte(), companyId);
  if (modifie) revalider(companyId);
  return resultat;
}
