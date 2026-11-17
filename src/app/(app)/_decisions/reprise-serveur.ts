import type { SupabaseClient } from "@supabase/supabase-js";
import { lireChantier } from "@/chantiers/lecture";
import type { Liste } from "@/chantiers/rail";
import type { Database } from "@/lib/database.types";
import { retirerDecisionTri } from "@/triage/gestes";
import {
  appliquerReprise,
  bilanReprise,
  BROUILLONS_SUPPRIMABLES,
  MESSAGES_SUPPRIMABLES,
  repriseDe,
  suppressionsParEntreprise,
  type Annonce,
  type Reprise,
  type SuppressionDe,
} from "./reprise";
import { lireLignesReprise } from "./reprise-lecture";

// Le cœur de « Remettre à trier », côté serveur, avec le client donné. Module ordinaire (pas une action) : seule l'action
// remettreATrier (actions.ts, qui vérifie l'utilisateur et l'entreprise) l'appelle ; les tests lui passent un faux client.

type Client = SupabaseClient<Database>;

/** Où est le chantier après une remise à trier : la liste relue (étape ou état hors du rail), ou null s'il n'est plus sur aucune. */
/** Les colonnes d'une lettre que la base ne laisse écrire que par ses fonctions (dépôt, premier export en Word). */
const COLONNES_GARDEES = /^(depose_|exportee_le$)/;

export type ApresReprise = { error: string } | { liste: Liste | null; relu: boolean };

/**
 * Défait les décisions de la portée en une fois, par la base (tri_retirer_decision) : pour une entreprise (pour), sa décision
 * seule, même venue d'une mise de côté en bloc ou d'une décision pour tout le chantier (les autres entreprises gardent la leur,
 * copiée) ; pour tout le groupe (null), toutes. Rien à retirer (quelqu'un a retrié entre-temps) : retrie. n : 1 si fait.
 */
export async function defaireDecisions(supabase: Client, projectId: string, pour: string | null): Promise<{ n: number; erreur: boolean; retrie?: boolean; message?: string }> {
  const r = await retirerDecisionTri(supabase, projectId, pour);
  if (r.ok) return { n: 1, erreur: false };
  console.error("Remettre à trier : retrait refusé par la base", { projectId, code: r.code });
  if (r.code === "P0002") return { n: 0, erreur: false, retrie: true };
  // Un refus arrivé sans code (un refus accentué de la base, refus-de-la-base.md) : « rien à reprendre » et un vrai refus se
  // ressemblent ; l'état relu tranche. Plus aucune décision à retirer : le chantier est déjà retrié, rien n'a échoué.
  if (!r.code && (await plusRienARetirer(supabase, projectId, pour))) return { n: 0, erreur: false, retrie: true };
  // 55000 (une lettre partie, un message commun, un devis…) : la phrase claire de retirerDecisionTri remonte telle quelle.
  return { n: 0, erreur: true, ...(r.code === "55000" ? { message: r.error } : {}) };
}

/** Plus aucune décision à retirer (pour cette entreprise, ou pour tout le chantier) ; false dans le doute (lecture manquée). */
async function plusRienARetirer(supabase: Client, projectId: string, pour: string | null): Promise<boolean> {
  const parEntreprise = supabase.from("project_company_triage").select("id", { count: "exact", head: true }).eq("project_id", projectId);
  const [{ count, error }, chantier] = await Promise.all([
    pour ? parEntreprise.eq("company_id", pour) : parEntreprise,
    pour ? Promise.resolve({ data: null, error: null }) : supabase.from("project_triage").select("decision").eq("project_id", projectId).maybeSingle(),
  ]);
  if (error || chantier.error) return false;
  return (count ?? 0) === 0 && !chantier.data;
}

/** Supprime les lignes données une par une, à la date de modification relue ; rend le nombre supprimé (une erreur arrête). */
async function supprimerUneParUne(
  lignes: readonly { id: string; updated_at: string }[],
  supprimer: (l: { id: string; updated_at: string }) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
): Promise<{ n: number; erreur: boolean }> {
  let n = 0;
  for (const l of lignes) {
    const { data, error } = await supprimer(l);
    if (error) return { n, erreur: true };
    n += data?.length ?? 0;
  }
  return { n, erreur: false };
}

export async function remettreAvec(
  supabase: Client,
  projectId: string,
  annonce: Annonce,
  entreprise: string | null,
  revalider: (projectId: string) => void,
  /** Le client de service : seul à pouvoir remettre la date d'origine du premier export en Word (lettre_exportee_remettre). */
  admin: Client = supabase,
): Promise<ApresReprise> {
  // La portée est celle que l'écran a lue et montrée (« Pour Chauffage seulement », « Pour tout le groupe ») : l'action vérifie
  // seulement qu'elle désigne une entreprise active.
  const pour = annonce.pour;
  let lue;
  try {
    lue = (await lireLignesReprise(supabase, [projectId], pour)).get(projectId)!;
  } catch (error) {
    console.error("Remettre à trier : lecture impossible", { projectId, erreur: (error as Error).message });
    return { error: "Lecture impossible : réessayez." };
  }
  const bilan = bilanReprise(lue.lignes, annonce);
  if (!bilan.ok) {
    // Refus : la page se relit, pour que l'écran dise ce que la base dit (le bouton disparaît s'il n'a plus lieu d'être).
    revalider(projectId);
    return { error: bilan.message };
  }
  const { copies } = lue;
  const issue = await appliquerReprise(
    {
      defaireDecision: () => defaireDecisions(supabase, projectId, pour),
      // Seulement les lignes annoncées, à la date de modification relue, dans les statuts que le bilan accepte, jamais une ligne
      // datée d'un envoi ; comptées : une lettre partie, réservée pour l'envoi, imprimée ou retouchée entre-temps n'est pas
      // supprimée, et le compte faux arrête tout.
      supprimerBrouillons: async () => {
        const r = await supprimerUneParUne(bilan.brouillons, (l) =>
          supabase
            .from("offer_drafts")
            .delete()
            .eq("id", l.id)
            .eq("updated_at", l.updated_at)
            .eq("project_id", projectId)
            .is("sent_at", null)
            // Une offre déposée entre la lecture et la suppression n'est jamais supprimée.
            .is("depose_le", null)
            .in("status", [...BROUILLONS_SUPPRIMABLES])
            .select("id"),
        );
        if (r.erreur) console.error("Remettre à trier : suppression des brouillons", { projectId, supprimes: r.n });
        return r;
      },
      supprimerMessages: async () => {
        const r = await supprimerUneParUne(bilan.messages, (l) =>
          supabase
            .from("project_contacts")
            .delete()
            .eq("id", l.id)
            .eq("updated_at", l.updated_at)
            .eq("project_id", projectId)
            .is("sent_at", null)
            .in("status", [...MESSAGES_SUPPRIMABLES])
            .select("id"),
        );
        if (r.erreur) console.error("Remettre à trier : suppression des messages", { projectId, supprimes: r.n });
        return r;
      },
      // Remise sans écraser : une ligne encore là (pas supprimée, ou décidée entre-temps par quelqu'un) reste telle quelle. Les
      // messages d'abord (les brouillons d'un message commun y renvoient), puis les brouillons ; un brouillon resté en place qui
      // a perdu son lien (contact_id vidé par la suppression de son message) le retrouve.
      remettre: async ({ messages, brouillons }) => {
        const erreurs: unknown[] = [];
        if (messages && copies.messages.length > 0) erreurs.push((await supabase.from("project_contacts").upsert(copies.messages as never, { onConflict: "id", ignoreDuplicates: true })).error);
        if (brouillons && copies.brouillons.length > 0) {
          // Jamais les colonnes que la base garde (elle refuse toute écriture directe, même à la remise d'une copie, et le refus
          // ferait perdre toute la remise) : le dépôt (depose_*, une offre déposée n'est jamais supprimée) et la date du premier
          // export en Word (exportee_le), remise ensuite à sa date d'origine (lettre_exportee_remettre, 20261116230000, par le
          // client de service) pour chaque lettre remise qui l'avait.
          const sansDepot = copies.brouillons.map((b) => Object.fromEntries(Object.entries(b).filter(([k]) => !COLONNES_GARDEES.test(k))));
          const { data: remises, error: erreurRemise } = await supabase.from("offer_drafts").upsert(sansDepot as never, { onConflict: "id", ignoreDuplicates: true }).select("id");
          erreurs.push(erreurRemise);
          const remisesIds = new Set((remises ?? []).map((r) => String(r.id)));
          for (const b of copies.brouillons) {
            if (!b.exportee_le || !remisesIds.has(String(b.id))) continue;
            // La date d'origine, lue dans la base avant la suppression (jamais reçue de l'écran) ; la base garde la plus ancienne.
            const { error: erreurMarque } = await admin.rpc("lettre_exportee_remettre", { p_draft: String(b.id), p_le: String(b.exportee_le) });
            // La marque d'export n'a pas pu être remise : la lettre nommée par son identifiant (ni nom ni contenu), pour la retrouver.
            if (erreurMarque) console.error("Remettre à trier : marque d'export en Word non remise", { draftId: String(b.id), code: erreurMarque.code ?? null });
            erreurs.push(erreurMarque);
          }
          for (const b of copies.brouillons) {
            if (typeof b.contact_id !== "string") continue;
            erreurs.push((await supabase.from("offer_drafts").update({ contact_id: b.contact_id } as never).eq("id", String(b.id)).is("contact_id", null)).error);
          }
        }
        return { erreur: erreurs.some(Boolean) };
      },
    },
    { messages: bilan.messages.length, brouillons: bilan.brouillons.length },
  );
  revalider(projectId);
  if (!issue.ok) {
    // Les échecs à moitié faits sont journalisés (sans nom ni contenu de lettre) : il faut alors vérifier ce chantier.
    if (issue.moitie) console.error("Remettre à trier : remise en état impossible", { projectId, etape: issue.etape });
    else if (issue.etape) console.error("Remettre à trier : arrêté et remis en état", { projectId, etape: issue.etape });
    return { error: issue.message };
  }
  try {
    const apres = await lireChantier(supabase, projectId, pour ? [pour] : entreprise ? [entreprise] : null);
    return { liste: apres?.liste ?? null, relu: true };
  } catch {
    // Écrit, mais la relecture a manqué : la page se relit d'elle-même ; on ne devine pas la liste.
    return { liste: null, relu: false };
  }
}

/**
 * Ce que « Annuler la décision » de la fiche complète fera, pour tout le groupe : le bilan de « Remettre à trier » (ce qui sera
 * supprimé), ou la raison du refus (une lettre au courrier à poster, imprimée ou partie, un devis…). Sans décision : rien.
 */
export async function bilanDeLAnnulation(
  supabase: Client,
  projectId: string,
  decide: boolean,
): Promise<{ reprise: Reprise | null; refus: string | null; suppressions?: SuppressionDe[] }> {
  if (!decide) return { reprise: null, refus: null };
  try {
    const lue = (await lireLignesReprise(supabase, [projectId], null)).get(projectId);
    const bilan = lue ? bilanReprise(lue.lignes, null) : null;
    if (!bilan) return { reprise: null, refus: null };
    if (!bilan.ok) return { reprise: null, refus: bilan.message };
    const reprise = repriseDe(bilan);
    // Ce qui sera supprimé, entreprise par entreprise (l'action vaut pour tout le groupe).
    const brouillons = lue!.copies.brouillons.map((b) => ({ id: String(b.id), company_id: String(b.company_id), kind: String(b.kind), status: String(b.status) }));
    return { reprise, refus: null, suppressions: suppressionsParEntreprise(reprise, brouillons) };
  } catch (error) {
    console.error("Fiche : bilan de l'annulation impossible", { projectId, erreur: (error as Error).message });
    return { reprise: null, refus: "Lecture impossible : rechargez la page pour annuler la décision." };
  }
}
