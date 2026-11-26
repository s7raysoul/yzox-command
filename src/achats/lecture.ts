import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { erreurDeLecture } from "@/lib/supabase/base-occupee";
import { aRegarder, type ArticleLu, type CleArticle, type DocumentLu, type LigneAchat, type Sorte } from "./prix-achat";

// Prix d'achat fournisseurs : les lectures des écrans, avec la session de l'équipe (les règles des tables s'appliquent). Trois
// lectures, une par écran, toutes légères :
//  - la liste : un seul appel de prix_achat_articles (la base regroupe par article et cherche par mots) ;
//  - la fiche d'un article : une lecture de table, ses lignes avec leur document ;
//  - les factures déposées : une lecture de table, les documents.
// Le résumé des documents en tête de la liste (combien, combien à regarder) est une lecture de table de deux colonnes.

type Client = SupabaseClient<Database>;

/** Articles lus d'un coup : tout ce que la base rend (1000 au plus), pour que le filtre par fournisseur voie toute la liste. */
export const ARTICLES_MAX = 1000;

/** Les articles d'une sorte (payés ou proposés), pour un texte cherché ; la base rend aussi le total trouvé. */
export async function lireArticles(supabase: Client, sorte: Sorte, recherche: string): Promise<{ articles: ArticleLu[]; total: number }> {
  const { data, error } = await supabase.rpc("prix_achat_articles", {
    p_recherche: recherche || undefined,
    p_sorte: sorte,
    p_limite: ARTICLES_MAX,
    p_decalage: 0,
  });
  if (error) throw erreurDeLecture("Prix d'achat", error);
  const articles = (data ?? []).map((r) => ({
    ...r,
    dernier_prix: Number(r.dernier_prix),
    prix_min: Number(r.prix_min),
    prix_max: Number(r.prix_max),
  })) as ArticleLu[];
  return { articles, total: articles[0]?.total ?? 0 };
}

/** Le résumé des documents déposés : leur état seulement (une lecture de table) ; null si elle échoue (la carte le dit). */
export async function lireResumeDocuments(supabase: Client): Promise<{ n: number; aRegarder: number } | null> {
  const { data, error } = await supabase.from("prix_achat_documents").select("verdict, lignes_non_lues").limit(10_000);
  if (error) return null;
  return { n: data.length, aRegarder: data.filter(aRegarder).length };
}

/**
 * Les lignes d'un article (même regroupement que prix_achat_articles : fournisseur, article, monnaie ; l'unité se compare
 * ensuite), payées et proposées ensemble, avec leur document. Une lecture de table.
 */
export async function lireLignesArticle(supabase: Client, cle: CleArticle): Promise<LigneAchat[]> {
  const { data, error } = await supabase
    .from("prix_achat_lignes")
    .select(
      "id, rang, article, designation, complement, quantite, unite, prix_net_unitaire, montant, hors_total, nature, controle, explication, document:prix_achat_documents!inner(id, fournisseur, type_document, numero_document, version, date_document, monnaie, depose_le, cle_fournisseur)",
    )
    .eq("cle_article", cle.a)
    .eq("document.cle_fournisseur", cle.f)
    .eq("document.monnaie", cle.m)
    .eq("nature", "article")
    .gt("quantite", 0)
    .gt("prix_net_unitaire", 0)
    .limit(2000);
  if (error) throw erreurDeLecture("Prix d'achat, article", error);
  return (data ?? []).map((l) => ({
    ...l,
    quantite: Number(l.quantite),
    prix_net_unitaire: Number(l.prix_net_unitaire),
    montant: Number(l.montant),
  })) as LigneAchat[];
}

/** Tous les documents déposés, le plus récent d'abord (date du document, puis dépôt). Une lecture de table. */
export async function lireDocuments(supabase: Client): Promise<DocumentLu[]> {
  const { data, error } = await supabase
    .from("prix_achat_documents")
    .select(
      "id, fournisseur, type_document, numero_document, version, date_document, monnaie, total_ht_imprime, somme_des_lignes, ecart, verdict, explication, nombre_lignes, lignes_non_lues, depose_le",
    )
    .order("date_document", { ascending: false, nullsFirst: false })
    .order("depose_le", { ascending: false })
    .limit(5000);
  if (error) throw erreurDeLecture("Prix d'achat, documents", error);
  return (data ?? []).map((d) => ({
    ...d,
    total_ht_imprime: d.total_ht_imprime === null ? null : Number(d.total_ht_imprime),
    somme_des_lignes: Number(d.somme_des_lignes),
    ecart: d.ecart === null ? null : Number(d.ecart),
  }));
}
