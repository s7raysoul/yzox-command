import type { SupabaseClient } from "@supabase/supabase-js";
import { comparer, type Comparaison, type PosteDuPatron } from "@/devis-recus/comparaison";
import { devisDeLaBase, entreeDeLaBase, parIdentifiant } from "@/devis-recus/de-la-base";
import type { PostesConnus } from "@/devis-recus/gestes";
import { libelleDuDevis, type DevisLu } from "@/devis-recus/lecture-devis";
import { nomsRetenus, type DevisNomme } from "@/devis-recus/entreprises";
import { postesDeLaCible } from "@/devis-recus/postes";
import type { Database } from "@/lib/database.types";

// « Devis à comparer » : la lecture d'une comparaison pour les écrans et les actions (session de l'administrateur ; les
// règles de la base, is_admin(), décident). Que des lectures simples de tables (aucune lecture lourde) : le devis reçu, ses
// chapitres et ses lignes, la comparaison, ses rapprochements et ses gestes, et la cible (la bibliothèque, ou un devis).
// Le résultat se recalcule en code (comparer). Le prix d'achat (le champ `interne`) n'est pas lu ici : il demanderait la
// lecture lourde prix_achat_articles (à brancher plus tard, sur demande de l'écran).

type Client = SupabaseClient<Database>;

/**
 * Les noms d'entreprise de tous les devis reçus (une lecture de table simple, 1000 au plus) : de quoi retenir une seule forme
 * d'affichage par entreprise (src/devis-recus/entreprises.ts).
 */
export async function lireLesNoms(supabase: Client): Promise<DevisNomme[]> {
  const { data } = await supabase.from("devis_recus").select("id, entreprise, localite, nombre_elements, depose_le").limit(1000);
  return data ?? [];
}

export type ComparaisonOuverte = {
  comparaisonId: string;
  devisId: string;
  companyId: string;
  cible: "prix_poses" | "devis";
  quoteId: string | null;
  projectId: string | null;
  /** L'architecte qui a remis ce devis, s'il l'a relié. */
  architecteId: string | null;
  /** Le libellé composé par le code (entreprise, date, nature) : jamais un texte de l'IA. */
  libelle: string;
  devis: Omit<DevisLu, "lignes" | "chapitres">;
  chapitres: DevisLu["chapitres"];
  comparaison: Comparaison;
  /**
   * Un rapprochement (ou la lecture qui le fera) est en file ou en cours en tâche de fond : l'écran le dit et se relit. Lu sur
   * la tâche, pas sur l'absence de rapprochements : un rapprochement qui ne trouve rien n'écrit aucune ligne (essai du
   * 11.12.2026), et l'écran ne doit pas attendre pour toujours.
   */
  enRapprochement: boolean;
  /**
   * Ajout du 11.12.2026 (deuxième passe de la base) : son devis cible a été effacé. La comparaison se lit seulement : aucun
   * geste, aucun rapprochement ; ses prix saisis restent lisibles. L'écran dit « Votre devis a été effacé ».
   */
  devisEfface: boolean;
};

/** Une tâche en file ou en cours vise-t-elle cette comparaison (« rapprocher ») ou ce devis (« lire », par son empreinte) ? */
export function tacheEnCours(charges: readonly unknown[], comparaisonId: string, empreinte: string): boolean {
  return charges.some((c) => {
    const x = (c && typeof c === "object" ? c : {}) as { sorte?: unknown; comparaisonId?: unknown; md5?: unknown };
    return (x.sorte === "rapprocher" && x.comparaisonId === comparaisonId) || (x.sorte === "lire" && x.md5 === empreinte);
  });
}

export type Lu = {
  ouverte: ComparaisonOuverte;
  connus: PostesConnus;
  postes: (PosteDuPatron & { quantite: number })[];
  devisComplet: DevisLu;
  /** Le résumé pour la liste n'est pas encore gardé en base (à poser après ce calcul). */
  resumeVide: boolean;
  /** Le résumé gardé en base, tel quel (à comparer au calcul : resumeAReposer). */
  resumeGarde: unknown;
};

/** Lit une comparaison et la calcule ; null si elle n'existe pas (ou si la session ne la voit pas). */
export async function lireUneComparaison(
  supabase: Client,
  comparaisonId: string,
  /** Les postes déjà lus pour une même cible (la liste lit plusieurs comparaisons : la bibliothèque n'est lue qu'une fois). */
  postesLus?: Map<string, Promise<(PosteDuPatron & { quantite: number })[]>>,
): Promise<Lu | null> {
  const { data: comp } = await supabase.from("devis_recus_comparaisons").select("id, devis_id, company_id, cible, quote_id, devis_efface_le, resume").eq("id", comparaisonId).maybeSingle();
  if (!comp) return null;
  const [d, ch, li, ra, ge, taches, noms] = await Promise.all([
    supabase.from("devis_recus").select("*").eq("id", comp.devis_id).maybeSingle(),
    supabase.from("devis_recus_chapitres").select("*").eq("devis_id", comp.devis_id),
    supabase.from("devis_recus_lignes").select("*").eq("devis_id", comp.devis_id).order("rang").limit(1500),
    supabase.from("devis_recus_rapprochements").select("rang, origine, confiance, poste_id, article_id, postes, note, poste_designation, poste_prix").eq("comparaison_id", comp.id),
    supabase.from("devis_recus_gestes").select("rang, sorte, prix, designation, unite, poste_id, postes, prix_poses, poste_designation, poste_prix").eq("comparaison_id", comp.id),
    // La tâche de cette comparaison (« rapprocher »), ou celle qui lit ce devis (elle ouvre et rapproche la comparaison).
    supabase.from("jobs").select("id, payload").eq("type", "devis_recu").in("status", ["queued", "running"]).limit(50),
    lireLesNoms(supabase),
  ]);
  if (!d.data || ch.error || li.error || ra.error || ge.error) return null;
  const devisComplet = devisDeLaBase(d.data, ch.data ?? [], li.data ?? []);
  const cle = `${comp.company_id}|${comp.cible}|${comp.quote_id ?? ""}`;
  if (postesLus && !postesLus.has(cle)) postesLus.set(cle, postesDeLaCible(supabase, comp));
  const postes = await (postesLus?.get(cle) ?? postesDeLaCible(supabase, comp));
  const connus = parIdentifiant(postes);
  const comparaison = comparer(entreeDeLaBase(devisComplet, ra.data ?? [], ge.data ?? [], connus));
  const { lignes: _l, chapitres, ...devis } = devisComplet;
  void _l;
  return {
    ouverte: {
      comparaisonId: comp.id,
      devisId: comp.devis_id,
      companyId: comp.company_id,
      cible: comp.cible === "devis" ? "devis" : "prix_poses",
      quoteId: comp.quote_id,
      projectId: d.data.project_id,
      architecteId: d.data.architect_id ?? null,
      // Le nom retenu pour cette entreprise (une seule forme d'un devis à l'autre) ; le devis lui-même garde le sien.
      libelle: libelleDuDevis({ ...devisComplet, entreprise: nomsRetenus(noms).get(comp.devis_id) ?? devisComplet.entreprise }),
      devis,
      chapitres,
      comparaison,
      enRapprochement: !comp.devis_efface_le && tacheEnCours((taches.data ?? []).map((t) => t.payload), comp.id, d.data.empreinte_fichier),
      devisEfface: Boolean(comp.devis_efface_le),
    },
    connus,
    postes,
    devisComplet,
    resumeVide: comp.resume === null,
    resumeGarde: comp.resume,
  };
}
