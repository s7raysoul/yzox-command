import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { erreurDeLecture } from "@/lib/supabase/base-occupee";
import type { ArticleAchat, PrixLu } from "./poste-sans-prix";
import type { CleArticle } from "./prix-achat";

// Le matériel d'un poste (lot « poste-materiel », écrans) : les lectures et les deux écritures des liens « ce poste de mes prix
// posés utilise cet article des prix d'achat » (migration 20261129100000), avec la session de l'équipe. Toutes les lectures
// sont légères (fonctions STABLE, hors de la file commune) :
//   - lireArticlesPayes : prix_achat_articles, sorte « factures » (la ligne « Matériel » et la recherche du matériel) ;
//   - lireBibliotheque : poste_materiel_de_entreprise (les prix posés d'une entreprise, chacun avec son lien) ;
//   - lirePrixPayes : poste_materiel_prix_payes (les lignes payées de 1 à 20 articles, avec leur rabais : le calcul) ;
//   - lireLiensDeLArticle : poste_materiel_de_article (la fiche d'un article).
// Les écritures passent par poste_materiel_lier et poste_materiel_delier, qui contrôlent tout (équipe, poste, article,
// quantité). La bibliothèque de prix (price_items) n'est jamais écrite d'ici, ni la désignation d'un poste de devis.

type Client = SupabaseClient<Database>;

/** Un article payé tel que les écrans du poste le voient : l'article du calcul, sa clé, son numéro. */
export type ArticleVu = ArticleAchat & { k: CleArticle; numero: string | null };

/** La clé d'un article en un texte (pour ArticleAchat.cle, les Map et les clés de React). */
export const cleEnTexte = (k: CleArticle) => JSON.stringify([k.f, k.a, k.u, k.m]);

/** Articles lus d'un coup : tout ce que la base rend (1000 au plus, comme la page Prix d'achat). */
export const ARTICLES_MAX = 1000;

const n = (x: unknown) => Number(x);
const nulOuTexte = (x: unknown) => (x === null || x === undefined || x === "" ? null : String(x));

/** Tous les articles payés (factures des documents qui comptent), le plus récent d'abord. Un appel de prix_achat_articles. */
export async function lireArticlesPayes(supabase: Client): Promise<ArticleVu[]> {
  const { data, error } = await supabase.rpc("prix_achat_articles", { p_sorte: "factures", p_limite: ARTICLES_MAX, p_decalage: 0 });
  if (error) throw erreurDeLecture("Matériel d'un poste, prix d'achat", error);
  return (data ?? []).map((r) => {
    const k = { f: r.cle_fournisseur, a: r.cle_article, u: r.cle_unite, m: r.monnaie };
    return {
      k,
      cle: cleEnTexte(k),
      numero: nulOuTexte(r.article),
      fournisseur: r.fournisseur,
      designation: nulOuTexte(r.designation),
      complement: nulOuTexte(r.complement),
      unite: nulOuTexte(r.unite),
      monnaie: r.monnaie,
      dernier_prix: n(r.dernier_prix),
      dernier_le: nulOuTexte(r.dernier_le),
      prix_min: n(r.prix_min),
      prix_max: n(r.prix_max),
      achats: n(r.achats),
      sorte: "paye" as const,
    };
  });
}

/** Le lien d'un poste de la bibliothèque, tel que la base le rattache (lie, a_confirmer) ou l'a perdu (absent). */
export type LienVu = {
  id: string;
  etat: "lie" | "a_confirmer" | "absent";
  k: CleArticle;
  quantite: number;
  /** Ce qu'on a vu de l'article à la confirmation : il se nomme même sans prix. */
  article: { fournisseur: string; numero: string | null; designation: string | null; complement: string | null; unite: string | null };
  /** paye : au moins un prix payé qui compte ; propose : seulement des offres ; sans_prix : plus aucun document qui compte. */
  articleEtat: "paye" | "propose" | "sans_prix";
  dernierPrix: number | null;
  dernierLe: string | null;
  /** La désignation et l'unité du poste au moment de la confirmation (un poste « à confirmer » a changé depuis). */
  designationConfirmee: string;
  uniteConfirmee: string;
};

/** Un prix posé d'une entreprise, avec son lien s'il en a un. */
export type PosteAvecLien = { id: string; designation: string; unite: string | null; cfc: string | null; prix: number | null; lien: LienVu | null };

function lienDe(r: Database["public"]["Functions"]["poste_materiel_de_entreprise"]["Returns"][number]): LienVu | null {
  // Les types générés disent ces colonnes toujours remplies : sans lien (etat « sans_lien »), elles sont vides.
  if (!r.lien_id || r.etat === "sans_lien") return null;
  return {
    id: r.lien_id,
    etat: r.etat as LienVu["etat"],
    k: { f: r.cle_fournisseur, a: r.cle_article, u: r.cle_unite, m: r.monnaie },
    quantite: n(r.quantite_par_unite),
    article: {
      fournisseur: r.article_fournisseur,
      numero: nulOuTexte(r.article_numero),
      designation: nulOuTexte(r.article_designation),
      complement: nulOuTexte(r.article_complement),
      unite: nulOuTexte(r.article_unite),
    },
    articleEtat: (r.article_etat ?? "sans_prix") as LienVu["articleEtat"],
    dernierPrix: r.dernier_prix_paye === null || r.dernier_prix_paye === undefined ? null : n(r.dernier_prix_paye),
    dernierLe: nulOuTexte(r.dernier_paye_le),
    designationConfirmee: r.lien_designation ?? "",
    uniteConfirmee: r.lien_unite ?? "",
  };
}

/**
 * Les prix posés d'une entreprise, chacun avec son lien (un appel de poste_materiel_de_entreprise), et les liens « absent »
 * (le poste n'est plus dans la bibliothèque). poste : un seul prix posé.
 */
export async function lireBibliotheque(supabase: Client, companyId: string, poste?: string): Promise<{ postes: PosteAvecLien[]; absents: LienVu[] }> {
  const { data, error } = await supabase.rpc("poste_materiel_de_entreprise", poste ? { p_company: companyId, p_poste: poste } : { p_company: companyId });
  if (error) throw erreurDeLecture("Matériel des prix posés", error);
  const postes: PosteAvecLien[] = [];
  const absents: LienVu[] = [];
  for (const r of data ?? []) {
    const lien = lienDe(r);
    // Un lien « absent » n'a pas de poste (poste_id vide, malgré les types générés).
    if (!r.poste_id) {
      if (lien) absents.push(lien);
      continue;
    }
    postes.push({ id: r.poste_id, designation: r.poste_designation, unite: nulOuTexte(r.poste_unite), cfc: nulOuTexte(r.poste_cfc), prix: r.poste_prix === null || r.poste_prix === undefined ? null : n(r.poste_prix), lien });
  }
  return { postes, absents };
}

/**
 * Les lignes payées de 1 à 20 articles (un appel de poste_materiel_prix_payes) : chaque article avec son dernier prix, le plus
 * bas, le plus haut, ses achats, et ses prix ligne par ligne (rabais imprimé, date), du plus récent au plus ancien. Un article
 * sans prix payé n'est pas dans la réponse.
 */
export async function lirePrixPayes(supabase: Client, cles: readonly CleArticle[]): Promise<Map<string, ArticleVu>> {
  const uniques = [...new Map(cles.map((k) => [cleEnTexte(k), k])).values()].slice(0, 20);
  const rendu = new Map<string, ArticleVu>();
  if (uniques.length === 0) return rendu;
  const { data, error } = await supabase.rpc("poste_materiel_prix_payes", {
    p_articles: uniques.map((k) => ({ cle_fournisseur: k.f, cle_article: k.a, cle_unite: k.u, monnaie: k.m })),
  });
  if (error) throw erreurDeLecture("Matériel d'un poste, prix payés", error);
  for (const r of data ?? []) {
    const k = { f: r.cle_fournisseur, a: r.cle_article, u: r.cle_unite, m: r.monnaie };
    const cle = cleEnTexte(k);
    const ligne: PrixLu = { prix: n(r.prix_net_unitaire), rabais_pct: r.rabais_pct === null || r.rabais_pct === undefined ? null : n(r.rabais_pct), le: nulOuTexte(r.date_document) };
    const deja = rendu.get(cle);
    if (deja) {
      deja.lignes!.push(ligne);
      continue;
    }
    // recent = 1 : la ligne du dernier prix (les lignes arrivent de la plus récente à la plus ancienne).
    rendu.set(cle, {
      k,
      cle,
      numero: nulOuTexte(r.article),
      fournisseur: r.fournisseur,
      designation: nulOuTexte(r.designation),
      complement: nulOuTexte(r.complement),
      unite: nulOuTexte(r.unite),
      monnaie: r.monnaie,
      dernier_prix: ligne.prix,
      dernier_le: ligne.le,
      prix_min: n(r.prix_min),
      prix_max: n(r.prix_max),
      achats: n(r.achats),
      sorte: "paye",
      lignes: [ligne],
    });
  }
  // Une ligne payée sans date ne sert pas de « dernier prix » : le dernier, c'est la plus récente des lignes datées.
  for (const a of rendu.values()) {
    const datee = a.lignes!.find((l) => l.le != null);
    a.dernier_prix = datee ? datee.prix : a.dernier_prix;
    a.dernier_le = datee ? datee.le : null;
    // Les bornes (« payé de … à … ») sans les lignes sans date, comme le dernier prix ; la base les compte encore.
    const datees = a.lignes!.filter((l) => l.le != null).map((l) => l.prix);
    if (datees.length > 0) {
      a.prix_min = Math.min(...datees);
      a.prix_max = Math.max(...datees);
    }
  }
  return rendu;
}

/** Un poste de la bibliothèque qui utilise un article (la fiche de l'article). */
export type PosteDeLArticle = {
  lienId: string;
  companyId: string;
  entreprise: string;
  etat: "lie" | "a_confirmer" | "absent";
  posteId: string | null;
  designation: string;
  unite: string | null;
  prix: number | null;
  quantite: number;
};

/** Les postes qui utilisent un article (un appel de poste_materiel_de_article), par entreprise puis désignation. */
export async function lireLiensDeLArticle(supabase: Client, k: CleArticle): Promise<PosteDeLArticle[]> {
  const { data, error } = await supabase.rpc("poste_materiel_de_article", { p_cle_fournisseur: k.f, p_cle_article: k.a, p_cle_unite: k.u, p_monnaie: k.m });
  if (error) throw erreurDeLecture("Prix d'achat, postes qui utilisent l'article", error);
  return (data ?? []).map((r) => ({
    lienId: r.lien_id,
    companyId: r.company_id,
    entreprise: r.entreprise,
    etat: r.etat as PosteDeLArticle["etat"],
    posteId: nulOuTexte(r.poste_id),
    designation: r.poste_designation,
    unite: nulOuTexte(r.poste_unite),
    prix: r.poste_prix === null || r.poste_prix === undefined ? null : n(r.poste_prix),
    quantite: n(r.quantite_par_unite),
  }));
}

/** Les paramètres de poste_materiel_lier, tels que poste_materiel_delier les rend pour « Annuler ». */
export type Refaire = { p_poste: string; p_cle_fournisseur: string; p_cle_article: string; p_cle_unite: string; p_monnaie: string; p_quantite_par_unite: number };

/** Une erreur de la base dite en mots : le message en français de la fonction (22023, 42501), sinon une phrase simple. */
function refus(error: { code?: string | null; message: string }, quoi: string): { error: string } {
  if (error.code === "22023" || error.code === "42501") return { error: error.message };
  return { error: `${quoi} impossible pour le moment. Réessayez.` };
}

/** « Ce poste utilise cet article » : crée ou remplace le lien (poste_materiel_lier). */
export async function lier(
  supabase: Client,
  p: { poste: string; k: CleArticle; quantite: number },
): Promise<{ error: string } | { action: "cree" | "remplace" | "inchange"; lienId: string; avant: { k: CleArticle; quantite: number; etat: string } | null }> {
  const { data, error } = await supabase.rpc("poste_materiel_lier", {
    p_poste: p.poste,
    p_cle_fournisseur: p.k.f,
    p_cle_article: p.k.a,
    p_cle_unite: p.k.u,
    p_monnaie: p.k.m,
    p_quantite_par_unite: p.quantite,
  });
  if (error) return refus(error, "Retenir ce matériel");
  const r = data as { action: "cree" | "remplace" | "inchange"; lien: { id: string }; avant: Record<string, unknown> | null };
  const a = r.avant;
  return {
    action: r.action,
    lienId: r.lien.id,
    avant: a
      ? { k: { f: String(a.cle_fournisseur), a: String(a.cle_article), u: String(a.cle_unite), m: String(a.monnaie) }, quantite: n(a.quantite_par_unite), etat: String(a.etat ?? "") }
      : null,
  };
}

/** Retire un lien (poste_materiel_delier) ; refaire : les paramètres qui le refont tel quel (« Annuler »), ou null. */
export async function delier(supabase: Client, lienId: string): Promise<{ error: string } | { action: "delie" | "absent"; refaire: Refaire | null }> {
  const { data, error } = await supabase.rpc("poste_materiel_delier", { p_lien: lienId });
  if (error) return refus(error, "Défaire le lien");
  const r = data as { action: "delie" | "absent"; refaire: Refaire | null };
  return { action: r.action, refaire: r.refaire ? { ...r.refaire, p_quantite_par_unite: n(r.refaire.p_quantite_par_unite) } : null };
}
