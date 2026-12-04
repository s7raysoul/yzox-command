import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { RECHECK_DAYS, RETRY_FAILED_DAYS } from "./coordonnees";
import { lireBudget, type Budget } from "./plafond";

// Le bloc « Recherche des coordonnées des architectes » des Réglages : le plafond du mois, ce qui a été dépensé, les fiches en
// attente, les dernières recherches du registre. Charge réelle : UNE lecture lourde (coordonnees_budget, légère en fait :
// la somme du mois du registre) ; le reste est lu dans les tables (un compte, huit lignes), hors de la file des lectures.

type Client = SupabaseClient<Database>;

export type DerniereRecherche = { id: string; le: string; fiche: string | null; resultat: string; coutUsd: number; declencheePar: string };

export type EtatRecherche = { budget: Budget | null; enAttente: number | null; dernieres: DerniereRecherche[] };

/** Les fiches en attente d'une recherche : les mêmes règles que coordonnees_a_chercher (sans les collectivités). */
export async function compterEnAttente(supabase: Client, maintenant = Date.now()): Promise<number | null> {
  const revoir = new Date(maintenant - RECHECK_DAYS * 86_400_000).toISOString();
  const reessai = new Date(maintenant - RETRY_FAILED_DAYS * 86_400_000).toISOString();
  let q = supabase
    .from("architects")
    .select("id", { count: "exact", head: true })
    .or("email.is.null,phone.is.null")
    .eq("ne_plus_contacter", false)
    .or(`email_checked_at.is.null,email_checked_at.lt.${revoir}`)
    .or(`email_search_failed_at.is.null,email_search_failed_at.lt.${reessai}`);
  for (const debut of ["commune d%", "ville d%", "etat d%", "état d%", "canton d%"]) q = q.not("name", "ilike", debut);
  const { count, error } = await q;
  return error ? null : (count ?? 0);
}

/**
 * Une réservation pas encore soldée : « en_cours » tant qu'elle a moins de 20 minutes (le délai de la base,
 * coordonnees_delai_perime, 20261210100000), « interrompue » au-delà (la base la soldera d'office à la prochaine
 * réservation ; elle reste comptée au pire).
 */
export const DELAI_PERIME_MS = 20 * 60_000;
export function resultatAffiche(resultat: string | null, chercheLe: string, maintenant = Date.now()): string {
  if (resultat) return resultat;
  return maintenant - new Date(chercheLe).getTime() >= DELAI_PERIME_MS ? "interrompue" : "en_cours";
}

export async function lireEtatRecherche(supabase: Client): Promise<EtatRecherche> {
  const [budget, enAttente, { data }] = await Promise.all([
    lireBudget(supabase),
    compterEnAttente(supabase),
    supabase
      .from("architectes_recherches")
      .select("id, cherche_le, resultat, cout_usd, declenchee_par, architects(name)")
      .order("cherche_le", { ascending: false })
      .limit(8),
  ]);
  return {
    budget,
    enAttente,
    dernieres: (data ?? []).map((r) => ({
      id: r.id,
      le: r.cherche_le,
      fiche: (r.architects as { name?: string } | null)?.name ?? null,
      resultat: resultatAffiche(r.resultat, r.cherche_le),
      coutUsd: Number(r.cout_usd),
      declencheePar: r.declenchee_par,
    })),
  };
}

/** Le montant saisi (« 5 », « 12,50 », « 0 ») : des dollars de 0 à 10 000, au centime ; sinon l'erreur en mots simples. */
export function lirePlafondSaisi(texte: unknown): { usd: number } | { error: string } {
  // « 1'000 », « 1’000 », « 5.- », « 5,50 $ », « USD 12 » : apostrophes de milliers, « .- » final, symbole retirés.
  const t = String(texte ?? "")
    .replace(/\s|\$|USD|CHF|['’]/gi, "")
    .replace(/[.,]-$/, "")
    .replace(",", ".");
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(t)) return { error: "Donnez un montant en dollars, par exemple 5 ou 12,50 (0 : aucune recherche)." };
  const usd = Number(t);
  if (usd > 10_000) return { error: "Le plafond est de 10 000 $ au plus." };
  return { usd };
}

// « en_cours » : une recherche réservée (coordonnees_reserver, 20261209100000) pas encore soldée ; comptée à son coût au pire.
export const RESULTATS: Record<string, string> = { trouve: "Trouvé", partiel: "En partie", rien: "Rien", echec: "Échec", en_cours: "En cours (comptée au pire)", interrompue: "Interrompue (comptée au pire)" };
