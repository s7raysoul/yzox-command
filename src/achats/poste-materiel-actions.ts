"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { articleDuVoisin, choisirVoisin, etatDuCalcul, type EtatProposition, type PosteVoisinVu } from "./aide-poste";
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

export type ReponseProposition = { aujourdhui: string; liste: PosteVoisinVu[]; etat: EtatProposition };

/**
 * « Proposer un prix » : le poste voisin (choisi, ou le plus proche), où en est son matériel, et le calcul quand tout est là.
 * nouveau : le matériel du poste sans prix (sa clé et sa quantité par unité), choisi à l'écran ; ses prix sont relus ici.
 */
export async function proposerUnPrix(input: {
  companyId: string;
  designation: string;
  unite: string;
  nouveau: { k: CleArticle; quantite: number };
  voisinId?: string | null;
}): Promise<{ error: string } | ReponseProposition> {
  const companyId = String(input?.companyId ?? "");
  const designation = String(input?.designation ?? "").trim().slice(0, 500);
  const unite = String(input?.unite ?? "").trim().slice(0, 20);
  const k = cleLue(input?.nouveau?.k);
  const quantite = quantiteLue(input?.nouveau?.quantite);
  const voisinId = input?.voisinId && UUID_RE.test(String(input.voisinId)) ? String(input.voisinId) : null;
  if (!UUID_RE.test(companyId) || !designation || !k || quantite === null) return { error: "Ce poste ne se calcule pas : désignation, unité ou matériel illisible." };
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
      return { aujourdhui, liste, etat: etatDuCalcul({ poste, choisi, nouveau: { article: { k } as ArticleVu, quantite }, prixPayes: new Map(), aujourdhui }) };
    }
    const prix = await lirePrixPayes(supabase, [ancien, k]);
    const article = prix.get(cleEnTexte(k));
    if (!article) return { error: "Le matériel de ce poste n'a plus de prix payé : choisissez-en un autre, ou tapez votre prix." };
    return { aujourdhui, liste, etat: etatDuCalcul({ poste, choisi, nouveau: { article, quantite }, prixPayes: prix, aujourdhui }) };
  } catch {
    return { error: "Le calcul ne se fait pas pour le moment. Vous pouvez taper votre prix." };
  }
}

/** Les écrans qui montrent les liens : la fiche d'un article et les prix posés se relisent à la prochaine visite. */
function rafraichir() {
  revalidatePath("/prix-achat/article");
  revalidatePath("/entreprises/[id]/prix", "page");
}

/**
 * « Retenir » : ce poste de la bibliothèque utilise cet article, avec cette quantité par unité. avant : ce que « Annuler »
 * remet (le lien remplacé), ou null.
 */
export async function retenirLeMateriel(input: { posteId: string; k: CleArticle; quantite: number }): Promise<
  { error: string } | { message: string; lienId: string; avant: { k: CleArticle; quantite: number } | null }
> {
  const posteId = String(input?.posteId ?? "");
  const k = cleLue(input?.k);
  const quantite = quantiteLue(input?.quantite);
  if (!UUID_RE.test(posteId) || !k || quantite === null) return { error: "Matériel illisible : rien n'est retenu." };
  const { supabase } = await requireUser().catch(() => ({ supabase: null }));
  if (!supabase) return refusSession;
  const r = await lier(supabase, { poste: posteId, k, quantite }).catch(() => ({ error: "Retenir ce matériel impossible pour le moment. Réessayez." }));
  if ("error" in r) return r;
  rafraichir();
  return {
    message: "C'est retenu pour la prochaine fois. Votre prix posé ne change pas.",
    lienId: r.lienId,
    // Seul un lien remplacé qui valait (« lie ») se remet tel quel ; un lien « à confirmer » repris ne se remet pas.
    avant: r.action === "remplace" && r.avant ? { k: r.avant.k, quantite: r.avant.quantite } : null,
  };
}

/** « Annuler » après « Retenir » : le lien retenu part ; le lien remplacé, s'il y en avait un, revient. */
export async function annulerRetenir(input: { posteId: string; lienId: string; avant: { k: CleArticle; quantite: number } | null }): Promise<{ error?: string }> {
  const posteId = String(input?.posteId ?? "");
  const lienId = String(input?.lienId ?? "");
  if (!UUID_RE.test(posteId) || !UUID_RE.test(lienId)) return { error: "Annulation impossible." };
  const { supabase } = await requireUser().catch(() => ({ supabase: null }));
  if (!supabase) return refusSession;
  const avant = input?.avant ? { k: cleLue(input.avant.k), quantite: quantiteLue(input.avant.quantite) } : null;
  if (avant && (!avant.k || avant.quantite === null)) return { error: "Annulation impossible." };
  if (avant) {
    // Le lien remplacé revient sur le même poste (le même lien, réécrit) : un seul geste.
    const r = await lier(supabase, { poste: posteId, k: avant.k!, quantite: avant.quantite! });
    if ("error" in r) return r;
  } else {
    const r = await delier(supabase, lienId);
    if ("error" in r) return r;
  }
  rafraichir();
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
  rafraichir();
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
  rafraichir();
  return {};
}
