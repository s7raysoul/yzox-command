"use server";

import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { annulationPossible, articleDuVoisin, choisirVoisin, cleDeCalcul, etatDuCalcul, type EtatProposition, type PosteVoisinVu, type QuantiteDemandee } from "./aide-poste";
import { delier, lier, lireArticlesPayes, lireBibliotheque, lirePrixPayes, cleEnTexte, type ArticleVu, type Refaire } from "./poste-materiel";
import type { CleArticle } from "./prix-achat";

// Les actions de l'aide devant un poste sans prix (lot « poste-materiel », écrans). Chacune relit avec la session de l'équipe
// (les règles des tables et des fonctions s'appliquent) et rend { error } ou ce que l'écran montre ; aucune ne redirige.
// Ce qu'elles lisent, et quand (CLAUDE.md, « charge réelle ») — toutes des lectures légères, hors de la file commune :
//   lireLeMateriel     : 1 lecture (prix_achat_articles) ; l'écran la garde (aide-client.ts) pour la ligne « Matériel », la
//                        recherche du matériel et les autres postes du même écran ;
//   proposerUnPrix     : 2 lectures (poste_materiel_de_entreprise, puis poste_materiel_prix_payes pour les deux articles) ;
//                        1 seule si le voisin n'a pas de matériel retenu (rien à lire de plus) ;
//   retenirLeMateriel  : 1 écriture (poste_materiel_lier) ; l'écran relance ensuite proposerUnPrix ;
//   defaireLeLien      : 1 écriture (poste_materiel_delier) ; refaireLeLien, annulerRetenir : 1 ou 2 écritures.
// Rien n'écrit la bibliothèque de prix (price_items), ni le poste d'un devis ou d'une offre : seul « Prendre », à l'écran,
// met le prix proposé dans la case Prix, comme une frappe.

const refusSession = { error: "Session expirée : reconnectez-vous." };

function cleLue(k: unknown): CleArticle | null {
  if (!k || typeof k !== "object") return null;
  const { f, a, u, m } = k as Record<string, unknown>;
  if (typeof f !== "string" || typeof a !== "string" || typeof u !== "string" || typeof m !== "string") return null;
  if (!f || f.length > 200 || !/^[nd]:/.test(a) || a.length > 600 || u.length > 20 || !/^[A-Z]{3}$/.test(m)) return null;
  return { f, a, u, m };
}

const quantiteLue = (q: unknown) => (typeof q === "number" && Number.isFinite(q) && q > 0 && q <= 1000 ? Number(q.toFixed(6)) : null);

/** Les articles payés, pour la ligne « Matériel » et la recherche du matériel. */
export async function lireLeMateriel(): Promise<{ error: string } | { articles: ArticleVu[]; aujourdhui: string }> {
  const { supabase } = await requireUser().catch(() => ({ supabase: null }));
  if (!supabase) return refusSession;
  try {
    return { articles: await lireArticlesPayes(supabase), aujourdhui: todayZurich() };
  } catch {
    return { error: "Les prix d'achat ne se lisent pas pour le moment. Vous pouvez taper votre prix." };
  }
}

/** cle : la clé de la demande (cleDeCalcul) ; l'écran ne laisse « Prendre » que si elle est celle de la saisie d'aujourd'hui. */
export type ReponseProposition = { cle: string; aujourdhui: string; liste: PosteVoisinVu[]; etat: EtatProposition };

/**
 * « Proposer un prix » : le poste voisin (choisi, ou le plus proche), où en est son matériel, et le calcul quand tout est là.
 * nouveau : le matériel du poste sans prix (sa clé) et sa quantité par unité (dite par le patron, ou trouvée par les règles,
 * ou rien) ; ses prix sont relus ici.
 */
export async function proposerUnPrix(input: {
  companyId: string;
  designation: string;
  unite: string;
  nouveau: { k: CleArticle; quantite: QuantiteDemandee };
  voisinId?: string | null;
}): Promise<{ error: string } | ReponseProposition> {
  const companyId = String(input?.companyId ?? "");
  const designationBrute = String(input?.designation ?? "");
  const uniteBrute = String(input?.unite ?? "");
  const designation = designationBrute.trim().slice(0, 500);
  const unite = uniteBrute.trim().slice(0, 20);
  const k = cleLue(input?.nouveau?.k);
  const q = input?.nouveau?.quantite;
  const quantite: QuantiteDemandee | null =
    q && (q.origine === "vous" || q.origine === "regles") && (q.nombre === null || quantiteLue(q.nombre) !== null) ? { nombre: q.nombre === null ? null : quantiteLue(q.nombre), origine: q.origine } : null;
  const voisinId = input?.voisinId && UUID_RE.test(String(input.voisinId)) ? String(input.voisinId) : null;
  if (!UUID_RE.test(companyId) || !designation || !k || !quantite) return { error: "Ce poste ne se calcule pas : désignation, unité ou matériel illisible." };
  // La clé de ce qui a été demandé, telle que l'écran la calcule (sans couper la saisie : elle doit être la même des deux côtés).
  const cle = cleDeCalcul({ companyId, designation: designationBrute, unite: uniteBrute, k: input.nouveau.k, quantite: input.nouveau.quantite, voisinId: input.voisinId ?? null });
  const { supabase } = await requireUser().catch(() => ({ supabase: null }));
  if (!supabase) return refusSession;
  try {
    const poste = { designation, unit: unite || null };
    const { postes } = await lireBibliotheque(supabase, companyId);
    const { liste, choisi } = choisirVoisin(poste, postes, voisinId);
    const ancien = articleDuVoisin(choisi);
    const aujourdhui = todayZurich();
    // Rien à lire de plus sans voisin relié : la question se pose d'abord.
    if (!choisi || !ancien) {
      return { cle, aujourdhui, liste, etat: etatDuCalcul({ poste, choisi, nouveau: { article: { k } as ArticleVu, quantite }, prixPayes: new Map(), aujourdhui }) };
    }
    const prix = await lirePrixPayes(supabase, [ancien, k]);
    const article = prix.get(cleEnTexte(k));
    if (!article) return { error: "Le matériel de ce poste n'a plus de prix payé : choisissez-en un autre, ou tapez votre prix." };
    return { cle, aujourdhui, liste, etat: etatDuCalcul({ poste, choisi, nouveau: { article, quantite }, prixPayes: prix, aujourdhui }) };
  } catch {
    return { error: "Le calcul ne se fait pas pour le moment. Vous pouvez taper votre prix." };
  }
}

// Aucune revalidation ici : les écrans qui montrent les liens (fiche d'un article, prix posés) sont rendus à chaque visite
// (session), et se relisent eux-mêmes après un geste (router.refresh). Une revalidation relirait aussi l'écran d'où vient le
// geste : le panneau du poste d'un devis se refermerait au milieu de « Proposer un prix ».

/**
 * « Retenir » : ce poste de la bibliothèque utilise cet article, avec cette quantité par unité. avant : ce que « Annuler »
 * remet (le lien remplacé), ou null.
 */
export async function retenirLeMateriel(input: { posteId: string; k: CleArticle; quantite: number }): Promise<
  { error: string } | { message: string; lienId: string; annulation: Annulation | null }
> {
  const posteId = String(input?.posteId ?? "");
  const k = cleLue(input?.k);
  const quantite = quantiteLue(input?.quantite);
  if (!UUID_RE.test(posteId) || !k || quantite === null) return { error: "Matériel illisible : rien n'est retenu." };
  const { supabase } = await requireUser().catch(() => ({ supabase: null }));
  if (!supabase) return refusSession;
  const r = await lier(supabase, { poste: posteId, k, quantite }).catch(() => ({ error: "Retenir ce matériel impossible pour le moment. Réessayez." }));
  if ("error" in r) return r;
  return { message: "C'est retenu pour la prochaine fois. Votre prix posé ne change pas.", lienId: r.lienId, annulation: annulationDe(r) };
}

/**
 * Ce que « Annuler » fait après « Retenir », pour remettre exactement l'état d'avant : retirer le lien créé, ou remettre le
 * lien remplacé. null : rien à défaire (le même lien, inchangé), ou impossible sans changer la base (un lien « à confirmer »
 * repris : la base l'a effacé) ; l'écran ne propose alors pas « Annuler ».
 */
export type Annulation = { sorte: "retirer" } | { sorte: "remettre"; k: CleArticle; quantite: number };

function annulationDe(r: { action: "cree" | "remplace" | "inchange"; avant: { k: CleArticle; quantite: number; etat: string } | null }): Annulation | null {
  if (r.action === "inchange" || !annulationPossible(r.avant)) return null;
  if (r.action === "remplace" && r.avant) return { sorte: "remettre", k: r.avant.k, quantite: r.avant.quantite };
  return r.action === "cree" ? { sorte: "retirer" } : null;
}

/** « Annuler » après « Retenir » : le lien retenu part, ou le lien remplacé revient. */
export async function annulerRetenir(input: { posteId: string; lienId: string; annulation: Annulation }): Promise<{ error?: string }> {
  const posteId = String(input?.posteId ?? "");
  const lienId = String(input?.lienId ?? "");
  if (!UUID_RE.test(posteId) || !UUID_RE.test(lienId)) return { error: "Annulation impossible." };
  const { supabase } = await requireUser().catch(() => ({ supabase: null }));
  if (!supabase) return refusSession;
  const a = input?.annulation;
  const avant = a?.sorte === "remettre" ? { k: cleLue(a.k), quantite: quantiteLue(a.quantite) } : null;
  if (a?.sorte !== "retirer" && (!avant || !avant.k || avant.quantite === null)) return { error: "Annulation impossible." };
  if (avant) {
    // Le lien remplacé revient sur le même poste (le même lien, réécrit) : un seul geste.
    const r = await lier(supabase, { poste: posteId, k: avant.k!, quantite: avant.quantite! });
    if ("error" in r) return r;
  } else {
    const r = await delier(supabase, lienId);
    if ("error" in r) return r;
  }
  return {};
}

/** « Défaire le lien » (fiche d'un article, panneau d'un prix posé) ; refaire : ce que « Annuler » renvoie tel quel. */
export async function defaireLeLien(lienId: string): Promise<{ error: string } | { message: string; refaire: Refaire | null }> {
  const id = String(lienId ?? "");
  if (!UUID_RE.test(id)) return { error: "Lien illisible." };
  const { supabase } = await requireUser().catch(() => ({ supabase: null }));
  if (!supabase) return refusSession;
  const r = await delier(supabase, id).catch(() => ({ error: "Défaire le lien impossible pour le moment. Réessayez." }));
  if ("error" in r) return r;
  return { message: r.action === "absent" ? "Ce lien était déjà défait." : "Lien défait. Aucun prix ne change.", refaire: r.refaire };
}

/** « Annuler » après « Défaire le lien » : le lien revient, tel qu'il était. */
export async function refaireLeLien(refaire: Refaire): Promise<{ error?: string }> {
  const posteId = String(refaire?.p_poste ?? "");
  const k = cleLue({ f: refaire?.p_cle_fournisseur, a: refaire?.p_cle_article, u: refaire?.p_cle_unite, m: refaire?.p_monnaie });
  const quantite = quantiteLue(Number(refaire?.p_quantite_par_unite));
  if (!UUID_RE.test(posteId) || !k || quantite === null) return { error: "Annulation impossible." };
  const { supabase } = await requireUser().catch(() => ({ supabase: null }));
  if (!supabase) return refusSession;
  const r = await lier(supabase, { poste: posteId, k, quantite });
  if ("error" in r) return r;
  return {};
}
