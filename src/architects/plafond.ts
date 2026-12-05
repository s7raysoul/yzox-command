import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Le plafond mensuel de la recherche des coordonnées : la base est le seul juge (20261209100000). Chaque recherche réserve son
// coût au pire par coordonnees_reserver (sous verrou, tous processus confondus) et le remplace par son coût réel par
// coordonnees_solder (src/architects/coordonnees.ts). Ici, seulement la lecture de l'état du mois (coordonnees_budget()) :
// pour les Réglages, l'essai et le résultat d'un passage. Les réservations en cours sont comprises dans le dépensé, à leur coût
// au pire, et montrées à part.

export type Budget = {
  budget_usd: number;
  depense_usd: number;
  reste_usd: number;
  /** Les recherches payantes du mois (20261212100000 : sans celles de la session de travail). */
  recherches: number;
  /** Les recherches faites depuis la session de travail ce mois (0 $) ; 0 si la base ne le dit pas encore. */
  recherches_session: number;
  /** Recherches faites sans IA ce mois (0 $, 20261213100000). */
  recherches_sans_ia: number;
  /** Réservations en cours (pas encore soldées), comptées à leur coût au pire. */
  en_cours: number;
  en_cours_usd: number;
};

/** Pour un membre qui n'est pas administrateur : qui règle le plafond, et où. */
export const PHRASE_ADMINISTRATEUR = "Un administrateur peut régler le plafond dans les Réglages.";

export const PLAFOND_A_ZERO =
  "Le plafond de la recherche des coordonnées est à 0 $ : aucune recherche payante n'est partie. Un administrateur le règle dans les Réglages.";
export const PLAFOND_ATTEINT = "Le plafond du mois est atteint : aucune recherche de plus n'est partie. Il se règle dans les Réglages ; ensuite, relancez la recherche par le bouton de la fiche.";

/** Le plafond du mois, lu dans la base (clé de service ou membre de l'équipe) ; null si illisible. */
export async function lireBudget(client: SupabaseClient<Database>): Promise<Budget | null> {
  const { data, error } = await client.rpc("coordonnees_budget");
  if (error || !data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" ? v : Number(v ?? NaN));
  const b = {
    budget_usd: n(d.budget_usd),
    depense_usd: n(d.depense_usd),
    reste_usd: n(d.reste_usd),
    recherches: n(d.recherches),
    recherches_session: n(d.recherches_session ?? 0),
    recherches_sans_ia: n(d.recherches_sans_ia ?? 0),
    en_cours: n(d.en_cours ?? 0),
    en_cours_usd: n(d.en_cours_usd ?? 0),
  };
  return Object.values(b).every(Number.isFinite) ? b : null;
}

/** La phrase du plafond à 0 : « Réglez-le » pour un administrateur, « Un administrateur le règle » pour les autres membres. */
export function phrasePlafondAZero(administrateur: boolean): string {
  return administrateur
    ? "Le plafond de la recherche des coordonnées est à 0 $ : aucune recherche payante ne part (le site du bureau est quand même lu, sans IA ni coût). Réglez-le dans les Réglages."
    : PLAFOND_A_ZERO;
}

/**
 * Le plafond du mois tel qu'il est réglé (dollars), lu par une lecture légère de app_settings (clé de service : la table est
 * fermée à l'équipe) ; null si illisible. Ne dit pas ce qui reste (pour cela : coordonnees_budget, une lecture lourde).
 */
export async function plafondDuMois(admin: SupabaseClient<Database>): Promise<number | null> {
  const { data, error } = await admin.from("app_settings").select("coordonnees_budget_usd").limit(1).maybeSingle();
  if (error || !data) return null;
  const n = Number((data as { coordonnees_budget_usd?: unknown }).coordonnees_budget_usd ?? 0);
  return Number.isFinite(n) ? n : null;
}

/** Le début du mois civil à l'heure de Zurich (minuit du 1er), comme coordonnees_budget(). */
export function debutDuMoisAZurich(maintenant = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit" }).formatToParts(maintenant);
  const an = Number(parts.find((p) => p.type === "year")?.value);
  const mois = Number(parts.find((p) => p.type === "month")?.value);
  const minuitUtc = Date.UTC(an, mois - 1, 1);
  // Le décalage de Zurich à cet instant (1 h en hiver, 2 h en été ; jamais de changement d'heure le 1er à minuit).
  const heure = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", hourCycle: "h23" }).format(new Date(minuitUtc)));
  return new Date(minuitUtc - heure * 3_600_000);
}

/**
 * Ce qui reste du plafond ce mois (dollars), par une lecture LÉGÈRE (clé de service, index sur la date
 * architectes_recherches_date_idx) : la somme des coûts du registre des recherches depuis le début du mois, réservations en
 * cours comprises, comme coordonnees_budget() (qui est une lecture lourde). Seules les lignes à plus de 0 $ sont rendues (une
 * recherche payante par ligne : bien moins que la limite de 1 000 lignes de l'API). 1 000 lignes rendues : la limite est
 * peut-être atteinte, le reste n'est pas sûr : null. null si illisible.
 */
export async function resteDuMois(admin: SupabaseClient<Database>, plafondUsd: number, maintenant = new Date()): Promise<number | null> {
  // Seulement les lignes qui coûtent : les recherches soldées payantes et les réservations en cours (leur coût au pire est dans
  // cout_usd) ; les lignes « session » et « sans_ia » (0 $) ne comptent pas et rempliraient la limite de 1 000 lignes de l'API.
  const { data, error } = await admin
    .from("architectes_recherches")
    .select("cout_usd")
    .gte("cherche_le", debutDuMoisAZurich(maintenant).toISOString())
    .gt("cout_usd", 0)
    .limit(1000);
  if (error || !data || data.length >= 1000) return null;
  const depense = data.reduce((s, r) => s + (Number((r as { cout_usd?: unknown }).cout_usd) || 0), 0);
  return Math.max(0, Math.round((plafondUsd - depense) * 1e4) / 1e4);
}
