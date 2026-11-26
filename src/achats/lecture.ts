import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { erreurDeLecture } from "@/lib/supabase/base-occupee";
import { nomMontre, resultatLu, type TacheLue } from "./depot";
import type { ArticleLu, CleArticle, DocumentLu, LigneAchat, Sorte } from "./prix-achat";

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

/** Les colonnes d'un document, avec celles du dépôt (compte, garde_le, lignes_de_cote, a_regarder : tenue par la base). */
const COLONNES_DOCUMENT =
  "id, fournisseur, type_document, numero_document, version, date_document, monnaie, total_ht_imprime, somme_des_lignes, ecart, verdict, explication, nombre_lignes, lignes_non_lues, depose_le, compte, garde_le, lignes_de_cote, a_regarder";

type DocumentBrut = Omit<DocumentLu, "total_ht_imprime" | "somme_des_lignes" | "ecart"> & { total_ht_imprime: unknown; somme_des_lignes: unknown; ecart: unknown };

function documentDe(d: DocumentBrut): DocumentLu {
  return {
    ...d,
    total_ht_imprime: d.total_ht_imprime === null ? null : Number(d.total_ht_imprime),
    somme_des_lignes: Number(d.somme_des_lignes),
    ecart: d.ecart === null ? null : Number(d.ecart),
    lignes_de_cote: Array.isArray(d.lignes_de_cote) ? d.lignes_de_cote : null,
  };
}

/**
 * Les documents déposés, pour la page Prix d'achat : combien (un compte, sans lire une ligne), et ceux qui attendent un choix
 * (« À vous de voir » : where a_regarder, la colonne tenue par la base, index à l'appui). Deux lectures de table légères ;
 * null si l'une échoue (la carte le dit).
 */
export async function lireDocumentsDuDepot(supabase: Client): Promise<{ n: number; aVoir: DocumentLu[] } | null> {
  const [compte, aVoir] = await Promise.all([
    supabase.from("prix_achat_documents").select("id", { count: "exact", head: true }),
    supabase.from("prix_achat_documents").select(COLONNES_DOCUMENT).eq("a_regarder", true).order("depose_le", { ascending: false }).limit(200),
  ]);
  if (compte.error || compte.count === null || aVoir.error) return null;
  return { n: compte.count, aVoir: (aVoir.data as unknown as DocumentBrut[]).map(documentDe) };
}

/** Un document et ses lignes (deux lectures de table) ; null s'il n'existe pas. */
export async function lireDocument(supabase: Client, id: string): Promise<{ doc: DocumentLu & { chemin_fichier: string | null }; lignes: LigneDuDocument[] } | null> {
  const d = await supabase.from("prix_achat_documents").select(`${COLONNES_DOCUMENT}, chemin_fichier`).eq("id", id).maybeSingle();
  if (d.error) throw erreurDeLecture("Prix d'achat, document", d.error);
  if (!d.data) return null;
  const { data, error } = await supabase
    .from("prix_achat_lignes")
    .select("id, rang, rubrique, commande, position, article, designation, complement, quantite, unite, prix_net, prix_pour, prix_net_unitaire, montant, hors_total, nature, controle, explication, saisie_main")
    .eq("document_id", id)
    .order("rang")
    .limit(2000);
  if (error) throw erreurDeLecture("Prix d'achat, lignes du document", error);
  const brut = d.data as unknown as DocumentBrut & { chemin_fichier: string | null };
  return {
    doc: { ...documentDe(brut), chemin_fichier: brut.chemin_fichier },
    lignes: (data ?? []).map((l) => ({
      ...l,
      quantite: Number(l.quantite),
      prix_net: l.prix_net === null ? null : Number(l.prix_net),
      prix_pour: Number(l.prix_pour),
      prix_net_unitaire: Number(l.prix_net_unitaire),
      montant: Number(l.montant),
    })),
  };
}

export type LigneDuDocument = {
  id: string;
  rang: number;
  rubrique: string | null;
  commande: string | null;
  position: string | null;
  article: string | null;
  designation: string | null;
  complement: string | null;
  quantite: number;
  unite: string | null;
  prix_net: number | null;
  prix_pour: number;
  prix_net_unitaire: number;
  montant: number;
  hors_total: boolean;
  nature: string;
  controle: string;
  explication: string | null;
  saisie_main: boolean;
};

/** Ce qu'on lit d'une lecture de facture (à plat) : jamais la lecture brute de l'IA gardée dans son résultat. */
export const COLONNES_TACHE =
  "id, status, created_at, started_at, error, nom:payload->>nom, issue:result->>issue, documentId:result->>documentId, fournisseur:result->>fournisseur, type:result->>type, numero:result->>numero, monnaie:result->>monnaie, total:result->>total, lignes:result->>lignes, deCote:result->>deCote, compte:result->>compte, deposeLe:result->>deposeLe, pourquoi:result->>pourquoi";

/** Les lectures de factures des dernières 24 heures, la plus récente d'abord (une lecture de table, 60 au plus). */
export async function lireLecturesRecentes(supabase: Client, maintenant = Date.now()): Promise<TacheLue[] | null> {
  const { data, error } = await supabase
    .from("jobs")
    .select(COLONNES_TACHE)
    .eq("type", "achats")
    .gte("created_at", new Date(maintenant - 24 * 3600_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(60);
  if (error) return null;
  return (data as unknown as Record<string, string | null>[]).map(tacheDe);
}

/** Une tâche lue (colonnes à plat) → ce que l'écran en montre. */
export function tacheDe(t: Record<string, string | null>): TacheLue {
  const resultat = t.issue
    ? resultatLu({
        issue: t.issue,
        nom: t.nom,
        documentId: t.documentId,
        fournisseur: t.fournisseur ?? "",
        type: t.type ?? "",
        numero: t.numero,
        monnaie: t.monnaie ?? "CHF",
        total: t.total === null || t.total === undefined ? null : Number(t.total),
        lignes: Number(t.lignes ?? 0),
        deCote: Number(t.deCote ?? 0),
        compte: t.compte === "true",
        deposeLe: t.deposeLe,
        pourquoi: t.pourquoi ?? "",
      })
    : null;
  return { id: String(t.id), status: String(t.status), created_at: String(t.created_at), started_at: t.started_at, error: t.error, nom: nomMontre(t.nom), resultat };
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
    // Seulement les documents dont les prix comptent (comme la liste, prix_achat_articles).
    .eq("document.compte", true)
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
  const r = await supabase
    .from("prix_achat_documents")
    .select(COLONNES_DOCUMENT)
    .order("date_document", { ascending: false, nullsFirst: false })
    .order("depose_le", { ascending: false })
    .limit(5000);
  if (r.error) throw erreurDeLecture("Prix d'achat, documents", r.error);
  return ((r.data ?? []) as unknown as DocumentBrut[]).map(documentDe);
}
