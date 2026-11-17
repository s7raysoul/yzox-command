import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { UUID_RE } from "@/lib/validation";
import { QUOTE_STALE_MS } from "./limits";
import { isPlanFolder, removePlanFolder } from "./storage";

// La lecture des plans par l'IA d'un devis, pour la nouvelle interface (module serveur) : où elle en est, l'arrêter, et
// reprendre le devis après un échec. Le lancement reste celui de toujours (joindrePlans → tâche « quote », runQuote) : la
// lecture ne part que sur un geste du patron, une seule à la fois par devis. Le statut et le dossier des plans ne
// s'écrivent qu'avec la clé de service (comme joindrePlans) : l'équipe ne les écrit pas.

type Client = SupabaseClient<Database>;

export type EtatLecture =
  /** Aucune lecture : devis tapé à la main, ou lecture finie sans erreur. */
  | { etat: "aucune" }
  /**
   * La tâche lit les plans : « Comptez quelques minutes », l'écran se relit de lui-même. `preparation` : « Partir des plans »,
   * les plans se préparent encore (plan publié, plans du dossier) ; la lecture partira d'elle-même, rien ne se tape.
   */
  | { etat: "en_cours"; depuis: string; preparation: boolean }
  /** En cours depuis plus que le délai de la tâche (20 minutes) : interrompue, à reprendre. */
  | { etat: "interrompue"; depuis: string; preparation: boolean }
  /** La lecture a échoué sur un devis neuf (aucun poste) : à reprendre. `preparation` : aucune lecture n'a eu lieu. */
  | { etat: "echouee"; erreur: string; preparation: boolean }
  /** Le devis est prêt, mais la dernière lecture de plans joints a échoué : ses postes sont intacts, l'erreur le dit. */
  | { etat: "echec_plans_joints"; erreur: string };

/**
 * `description` : les travaux à chiffrer ; vide sur un devis né pour « Partir des plans » tant qu'aucune lecture n'est
 * lancée (plans-joints.ts, enPreparation). Absente (undefined) : on ne sait pas, ce n'est pas une préparation.
 */
type Lu = { status: string; updated_at: string; error: string | null; description?: string | null };

const enPrep = (q: Lu) => typeof q.description === "string" && q.description.trim() === "";

/** Le refus au lancement d'une entreprise sans prix (et la phrase à dire à côté d'une entreprise grisée). */
export const BIBLIOTHEQUE_VIDE = "Bibliothèque de prix vide : ajoutez d'abord les prix de l'entreprise.";

/**
 * Les entreprises dont la bibliothèque de prix est vide (l'IA ne chiffrerait rien), pour griser d'avance « Partir des
 * plans » : la même lecture que le refus au lancement. Lecture seule (un compte par entreprise, sans lire une ligne), la
 * bibliothèque n'est jamais écrite. `illisibles` : le compte n'a pas pu se faire (base injoignable) ; l'écran ne les grise
 * pas (on ne sait pas), le lancement les refuse.
 */
export async function entreprisesSansPrix(supabase: Client, companyIds: readonly string[]): Promise<{ vides: string[]; illisibles: string[] }> {
  const ids = [...new Set(companyIds)].filter((id) => UUID_RE.test(id));
  const comptes = await Promise.all(
    ids.map(async (id) => {
      const { count, error } = await supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", id);
      return { id, vide: !error && !count, illisible: Boolean(error) || count === null };
    }),
  );
  return { vides: comptes.filter((c) => c.vide).map((c) => c.id), illisibles: comptes.filter((c) => !c.vide && c.illisible).map((c) => c.id) };
}

/**
 * Le refus au lancement : une entreprise sans prix, ou dont le compte n'a pas pu se faire. Rend la phrase, ou null.
 */
export async function refusBibliothequeVide(supabase: Client, companyIds: readonly string[]): Promise<string | null> {
  const { vides, illisibles } = await entreprisesSansPrix(supabase, companyIds);
  return vides.length || illisibles.length ? BIBLIOTHEQUE_VIDE : null;
}

/** Où en est la lecture des plans d'un devis (module pur ; `maintenant` pour les tests). */
export function etatDeLaLecture(q: Lu, maintenant = Date.now()): EtatLecture {
  const preparation = enPrep(q);
  if (q.status === "processing") {
    return maintenant - Date.parse(q.updated_at) > QUOTE_STALE_MS
      ? { etat: "interrompue", depuis: q.updated_at, preparation }
      : { etat: "en_cours", depuis: q.updated_at, preparation };
  }
  if (q.status === "error") return { etat: "echouee", erreur: q.error ?? "erreur inconnue", preparation };
  if (q.status === "done" && q.error) return { etat: "echec_plans_joints", erreur: q.error };
  return { etat: "aucune" };
}

/** Ce que l'écran dit de chaque état (une phrase, la même partout). */
export function phraseDeLaLecture(e: EtatLecture): string | null {
  switch (e.etat) {
    case "en_cours":
      if (e.preparation) return "Les plans se préparent pour la lecture par l'IA, puis elle commence d'elle-même : ses postes s'ajouteront ici, avec vos prix. Vous pouvez quitter la page.";
      return "L'IA lit les plans. Comptez quelques minutes : ses postes s'ajouteront ici d'eux-mêmes, avec vos prix. Vous pouvez continuer à taper, ou quitter la page.";
    case "interrompue":
      if (e.preparation) return "La préparation des plans a été interrompue avant la lecture : reprenez le devis, puis joignez les plans à nouveau.";
      return "La lecture des plans a été interrompue (délai dépassé) : reprenez le devis, puis joignez les plans à nouveau, si possible moins nombreux.";
    case "echouee":
      if (e.preparation) return `La préparation des plans a échoué : ${e.erreur.replace(/[.\s]+$/, "")}. Aucune lecture n'a eu lieu : reprenez le devis pour joindre les plans à nouveau ou taper vos postes.`;
      return `La lecture des plans a échoué : ${e.erreur.replace(/[.\s]+$/, "")}. Reprenez le devis pour joindre les plans à nouveau ou taper vos postes.`;
    case "echec_plans_joints":
      return `La lecture des plans joints a échoué : ${e.erreur.replace(/[.\s]+$/, "")}. Les postes du devis sont intacts.`;
    default:
      return null;
  }
}

/**
 * La seule règle de la lecture d'un devis pour la page, les listes et « le devis de ce dossier » : se prépare-t-il encore (ou
 * sa préparation a-t-elle échoué : aucune lecture n'a eu lieu), et le titre à dire (titreDeLaLecture).
 */
export function lectureDuDevis(q: Lu, maintenant = Date.now()): { preparation: boolean; titre: string | null } {
  const e = etatDeLaLecture(q, maintenant);
  return { preparation: "preparation" in e && e.preparation, titre: titreDeLaLecture(e) };
}

/** Le titre de la carte de la lecture (l'écran) : « préparation » quand aucune lecture n'a eu lieu ; null sans carte. */
export function titreDeLaLecture(e: EtatLecture): string | null {
  switch (e.etat) {
    case "en_cours":
      return e.preparation ? "Les plans se préparent" : "L'IA lit les plans";
    case "interrompue":
      return e.preparation ? "La préparation des plans a été interrompue" : "La lecture des plans a été interrompue";
    case "echouee":
      return e.preparation ? "La préparation des plans a échoué" : "La lecture des plans a échoué";
    case "echec_plans_joints":
      return "La lecture des plans joints a échoué";
    default:
      return null;
  }
}

/** Suivre la lecture (l'écran la relit pendant qu'elle tourne) : l'état, et la version à garder quand elle est finie. */
export async function lireLaLecture(supabase: Client, quoteId: string): Promise<{ error: string } | (EtatLecture & { version: number })> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data: q } = await supabase.from("quotes").select("status, updated_at, error, version, description").eq("id", quoteId).maybeSingle();
  if (!q) return { error: "Devis introuvable." };
  return { ...etatDeLaLecture(q), version: q.version };
}

/**
 * « Arrêter la lecture » (maquette, écran 13) : le devis redevient prêt tel qu'il était (ses postes restent), les plans sont
 * effacés. Une tâche pas encore partie ne lira rien ; une tâche déjà en train de lire n'écrira rien (runQuote n'écrit que
 * pour le dossier qu'elle a lu, sur un devis encore « en lecture »). L'appel à l'IA déjà parti ne se rattrape pas.
 */
export async function arreterLecture(supabase: Client, admin: Client, quoteId: string): Promise<{ error: string } | { companyId: string }> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data: q } = await supabase.from("quotes").select("company_id, status, plans_folder").eq("id", quoteId).maybeSingle();
  if (!q) return { error: "Devis introuvable." };
  if (q.status !== "processing") return { error: "Aucune lecture de plans en cours pour ce devis." };
  const { data, error } = await admin
    .from("quotes")
    .update({ status: "done", plans_folder: null, error: null })
    .eq("id", quoteId)
    .eq("status", "processing")
    .select("id");
  if (error) return { error: "Arrêt impossible pour le moment. Réessayez." };
  if (!data?.length) return { error: "La lecture vient de finir : rechargez la page." };
  if (q.plans_folder && isPlanFolder(q.company_id, q.plans_folder)) await removePlanFolder(admin, q.plans_folder);
  return { companyId: q.company_id };
}

/**
 * Reprendre un devis après une lecture échouée ou interrompue : il redevient prêt (ses postes, s'il en a, restent ; un devis
 * neuf reste vide), pour joindre les plans à nouveau ou taper ses postes. Rien n'est relu tout seul : la lecture ne part
 * que sur un nouveau geste (joindre des plans). Les plans d'un essai interrompu sont effacés.
 */
export async function reprendreApresEchec(supabase: Client, admin: Client, quoteId: string, maintenant = Date.now()): Promise<{ error: string } | { companyId: string }> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data: q } = await supabase.from("quotes").select("company_id, status, updated_at, error, plans_folder").eq("id", quoteId).maybeSingle();
  if (!q) return { error: "Devis introuvable." };
  const etat = etatDeLaLecture(q, maintenant).etat;
  if (etat === "en_cours") return { error: "La lecture est en cours : attendez qu'elle finisse, ou arrêtez-la." };
  if (etat !== "echouee" && etat !== "interrompue" && etat !== "echec_plans_joints") return { error: "Ce devis n'a pas de lecture à reprendre." };
  const { data, error } = await admin
    .from("quotes")
    .update({ status: "done", plans_folder: null, error: null })
    .eq("id", quoteId)
    .eq("status", q.status)
    .select("id");
  if (error) return { error: "Enregistrement impossible. Réessayez." };
  if (!data?.length) return { error: "Le devis a changé entre-temps : rechargez la page." };
  if (q.plans_folder && isPlanFolder(q.company_id, q.plans_folder)) await removePlanFolder(admin, q.plans_folder);
  return { companyId: q.company_id };
}
