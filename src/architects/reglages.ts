import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { RECHECK_DAYS, RETRY_FAILED_DAYS } from "./coordonnees";
import { phraseDuMotif } from "./motifs";
import { lireBudget, type Budget } from "./plafond";

// Le bloc « Recherche des coordonnées des architectes » des Réglages : le plafond du mois, ce qui a été dépensé, les fiches en
// attente, les dernières recherches du registre. Charge réelle : UNE lecture lourde (coordonnees_budget, légère en fait :
// la somme du mois du registre) ; le reste est lu dans les tables (deux comptes, huit lignes), hors de la file des lectures.

type Client = SupabaseClient<Database>;

export type DerniereRecherche = {
  id: string;
  le: string;
  fiche: string | null;
  resultat: string;
  coutUsd: number;
  declencheePar: string;
  /** Les phrases des motifs (pourquoi rien, ou pas tout, n'a été gardé) : src/architects/motifs.ts. */
  motifs: string[];
};

export type EtatRecherche = { budget: Budget | null; enAttente: number | null; dernieres: DerniereRecherche[] };

/**
 * Les fiches en attente d'une recherche du matin : les mêmes règles que coordonnees_a_chercher (sans les collectivités), et
 * sans les fiches importées du registre qu'aucun chantier ne cite (job.ts, cherchableLeMatin). Deux comptes légers de la
 * table : les fiches qui ne viennent pas du registre, puis celles du registre qui ont au moins un chantier (jointure interne).
 */
export async function compterEnAttente(supabase: Client, maintenant = Date.now()): Promise<number | null> {
  const revoir = new Date(maintenant - RECHECK_DAYS * 86_400_000).toISOString();
  const reessai = new Date(maintenant - RETRY_FAILED_DAYS * 86_400_000).toISOString();
  const compter = async (importees: boolean) => {
    let q = supabase
      .from("architects")
      .select(importees ? "id, projects!inner(id)" : "id", { count: "exact", head: true })
      .or("email.is.null,phone.is.null")
      .eq("ne_plus_contacter", false)
      .or(`email_checked_at.is.null,email_checked_at.lt.${revoir}`)
      .or(`email_search_failed_at.is.null,email_search_failed_at.lt.${reessai}`);
    q = importees ? q.eq("origine", "annuaire") : q.neq("origine", "annuaire");
    for (const debut of ["commune d%", "ville d%", "etat d%", "état d%", "canton d%"]) q = q.not("name", "ilike", debut);
    const { count, error } = await q;
    return error ? null : (count ?? 0);
  };
  const autres = await compter(false);
  const importees = autres === null ? null : await compter(true);
  return autres === null || importees === null ? null : autres + importees;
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
      .select("id, cherche_le, resultat, cout_usd, declenchee_par, motifs, architects(name)")
      // Les recherches payantes seulement : celles de la session de travail (0 $) sont comptées au-dessus (20261212100000).
      .neq("declenchee_par", "session")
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
      motifs: (r.motifs ?? []).map(phraseDuMotif),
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

/**
 * Le coût moyen constaté ce mois : les recherches soldées (le dépensé moins les réservations en cours, comptées au pire,
 * divisé par leur nombre), d'après coordonnees_budget ; null tant qu'aucune n'est soldée.
 */
export function coutMoyenConstate(b: Budget | null): { usd: number; n: number } | null {
  if (!b) return null;
  const n = b.recherches - b.en_cours;
  if (n <= 0) return null;
  return { usd: Math.max(0, b.depense_usd - b.en_cours_usd) / n, n };
}

/** Le retour vers une fiche d'architecte (« Revenir à la fiche ») : exactement « /architectes/<uuid> », sinon rien. */
export function retourVersUneFiche(v: unknown): string | null {
  return typeof v === "string" && /^\/architectes\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v) ? v : null;
}

/**
 * Pourquoi le plafond est en dollars, et un repère vrai : l'IA est facturée en dollars ; chaque recherche réserve son coût au
 * pire avant de partir ; le coût moyen constaté ce mois, s'il y en a un, sinon celui de l'essai du 4.12.2026 (28 fiches,
 * 2,08 $). Jamais un nombre exact de recherches promis.
 */
export function phraseDesDollars(auPire: number, moyenne: { usd: number; n: number } | null): string {
  const f = (n: number) => `${n.toFixed(2).replace(".", ",")} $`;
  const repere = moyenne
    ? `ce mois, une recherche a coûté ${f(moyenne.usd)} en moyenne`
    : `lors de l'essai du 4 décembre 2026, une recherche a coûté environ ${f(ESSAI_USD / ESSAI_FICHES)} en moyenne (${ESSAI_FICHES} fiches pour ${f(ESSAI_USD)})`;
  return `Le plafond est en dollars parce que l'IA est facturée en dollars. Une recherche ne part que s'il reste au moins ${f(auPire)} (son coût au pire, réservé avant de partir) ; elle ne paie ensuite que ce qu'elle a coûté : ${repere}. Le nombre de recherches possibles varie d'une fiche à l'autre.`;
}

/** L'essai payant du 4.12.2026 (docs/deploiement.md, v4.9) : 28 fiches, 2,08 $. */
export const ESSAI_FICHES = 28;
export const ESSAI_USD = 2.08;
