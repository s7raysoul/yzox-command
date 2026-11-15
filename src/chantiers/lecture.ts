import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { LISTES, lireChiffres, lireLigne, type ChiffresDuJour, type LigneBrute, type LigneChantier, type Liste } from "./rail";

// Lectures du rail des chantiers, des nombres du jour et de la recherche générale (fonctions SQL de la migration
// 20261115100000_rail_des_chantiers.sql). Les pages de la v4.0 lisent par ici : elles n'écrivent pas de SQL. Chaque lecture
// est faite avec le client de l'utilisateur (règles d'accès de l'équipe).

type Client = SupabaseClient<Database>;

/** Choix d'entreprises : null ou vide pour toutes. */
export type ChoixEntreprises = readonly string[] | null | undefined;

function companies(entreprises: ChoixEntreprises) {
  return entreprises && entreprises.length > 0 ? [...entreprises] : undefined;
}

/**
 * Chantiers du rail pour un choix d'entreprises, dans l'ordre des échéances (la plus proche d'abord, à l'heure près, sans
 * échéance ensuite), puis les plus récents dans leur étape. liste : seulement les chantiers d'un nombre du jour (LISTES),
 * lus avec la même condition que ce nombre. limite : au plus ce nombre de lignes (le nombre, lui, se lit dans
 * lireChiffresDuJour).
 */
export async function lireRail(
  client: Client,
  { aujourdhui = todayZurich(), entreprises, liste, limite }: { aujourdhui?: string; entreprises?: ChoixEntreprises; liste?: Liste; limite?: number } = {},
): Promise<LigneChantier[]> {
  let query = client.rpc("chantiers_rail", { p_today: aujourdhui, p_companies: companies(entreprises) });
  if (liste) query = query.eq(LISTES[liste].colonne, LISTES[liste].valeur);
  query = query
    .order("echeance_on", { ascending: true, nullsFirst: false })
    .order("echeance_at", { ascending: true, nullsFirst: false })
    .order("entre_le", { ascending: false })
    .order("cle");
  if (limite !== undefined) query = query.limit(Math.max(1, Math.floor(limite)));
  const { data, error } = await query;
  if (error) throw new Error(`Lecture des chantiers impossible : ${error.message}`);
  return ((data ?? []) as unknown as LigneBrute[]).map(lireLigne);
}

/** Tous les nombres du jour pour un choix d'entreprises, en un aller-retour. */
export async function lireChiffresDuJour(
  client: Client,
  { aujourdhui = todayZurich(), entreprises }: { aujourdhui?: string; entreprises?: ChoixEntreprises } = {},
): Promise<ChiffresDuJour> {
  const { data, error } = await client.rpc("chantiers_chiffres", { p_today: aujourdhui, p_companies: companies(entreprises) });
  if (error) throw new Error(`Lecture des nombres du jour impossible : ${error.message}`);
  return lireChiffres(data);
}

/** Familles de la recherche générale, dans l'ordre où elle les rend. */
export const FAMILLES = ["chantier", "architecte", "client", "lettre", "devis"] as const;

export type Famille = (typeof FAMILLES)[number];

export type ResultatRecherche = {
  famille: Famille;
  /** Le projet, l'architecte, le dernier devis du client, le brouillon ou le message commun, le devis. */
  id: string;
  projectId: string | null;
  titre: string;
  detail: string | null;
  /** enquete ou appel_offres (chantier), offre, prise_de_contact ou message_commun (lettre), statut du devis. */
  sorte: string | null;
  canton: string | null;
  quand: string | null;
  entreprises: string[];
};

type ResultatBrut = {
  famille: string;
  id: string;
  project_id: string | null;
  titre: string | null;
  detail: string | null;
  sorte: string | null;
  canton: string | null;
  quand: string | null;
  company_ids: string[] | null;
};

/** Texte assez long pour chercher : 2 caractères au moins, hors espaces (la base applique la même règle). */
export function rechercheValable(texte: string) {
  return texte.trim().replace(/\s+/g, " ").length >= 2;
}

/**
 * Recherche générale : au plus `limite` résultats par famille (1 à 20), rangés par famille. Un texte trop court ne fait
 * pas d'aller-retour et rend des familles vides.
 */
export async function chercher(client: Client, texte: string, limite = 5): Promise<Record<Famille, ResultatRecherche[]>> {
  const groupes = Object.fromEntries(FAMILLES.map((f) => [f, [] as ResultatRecherche[]])) as Record<Famille, ResultatRecherche[]>;
  if (!rechercheValable(texte)) return groupes;
  const { data, error } = await client.rpc("recherche_generale", { p_q: texte, p_limite: limite });
  if (error) throw new Error(`Recherche impossible : ${error.message}`);
  for (const row of (data ?? []) as unknown as ResultatBrut[]) {
    if (!(FAMILLES as readonly string[]).includes(row.famille)) continue;
    groupes[row.famille as Famille].push({
      famille: row.famille as Famille,
      id: row.id,
      projectId: row.project_id,
      titre: row.titre ?? "",
      detail: row.detail,
      sorte: row.sorte,
      canton: row.canton,
      quand: row.quand,
      entreprises: row.company_ids ?? [],
    });
  }
  return groupes;
}
