import type { SupabaseClient } from "@supabase/supabase-js";
import { lireChantier } from "@/chantiers/lecture";
import type { Liste } from "@/chantiers/rail";
import type { Database } from "@/lib/database.types";
import { annulerGesteTri } from "@/triage/gestes";
import { appliquerReprise, bilanReprise, BROUILLONS_SUPPRIMABLES, MESSAGES_SUPPRIMABLES, type Annonce } from "./reprise";
import { lireLignesReprise, type LigneDecision } from "./reprise-lecture";

// Le cœur de « Remettre à trier », côté serveur, avec le client donné. Module ordinaire (pas une action) : seule l'action
// remettreATrier (actions.ts, qui vérifie l'utilisateur et l'entreprise) l'appelle ; les tests lui passent un faux client.

type Client = SupabaseClient<Database>;

/** Où est le chantier après une remise à trier : la liste relue (étape ou état hors du rail), ou null s'il n'est plus sur aucune. */
export type ApresReprise = { error: string } | { liste: Liste | null; relu: boolean };

/** Au-delà, une boucle : on s'arrête (chaque geste défait peut en remettre un plus ancien de la même entreprise). */
const MAX_GESTES = 12;

/**
 * Défait les décisions de la portée : geste par geste, du plus récent au plus ancien, par la base (tri_annuler_geste) ; puis,
 * pour tout le groupe, la décision d'avant la v4.0 encore en place (pour tout le chantier) par l'ancien chemin, seulement s'il
 * ne reste aucune décision par entreprise (la base refuse sinon). Pour une entreprise : jamais un geste qui vaut aussi pour
 * d'autres, jamais une mise de côté en bloc, jamais une décision pour tout le chantier (le bilan les a déjà refusés ; si une
 * décision d'avant, revenue en chemin, est de cette sorte, on s'arrête là).
 */
export async function defaireDecisions(supabase: Client, projectId: string, pour: string | null): Promise<{ n: number; erreur: boolean; retrie?: boolean }> {
  let n = 0;
  for (let i = 0; i < MAX_GESTES; i++) {
    const { data, error } = await supabase
      .from("project_company_triage")
      .select("project_id, company_id, decision, cochees, liasse, geste, origine, decided_at")
      .eq("project_id", projectId);
    if (error) return { n, erreur: true };
    const lignes = (data ?? []) as unknown as LigneDecision[];
    const vues = lignes
      .filter((l) => l.origine === "entreprise" && (pour === null || l.company_id === pour))
      .sort((a, b) => Date.parse(b.decided_at) - Date.parse(a.decided_at));
    const derniere = vues[0];
    if (!derniere) {
      if (pour !== null) return lignes.some((l) => l.company_id === pour || l.company_id === null) ? { n, erreur: true } : { n, erreur: false, retrie: n === 0 };
      if (lignes.length === 0) return { n, erreur: false, retrie: n === 0 };
      // Tout le groupe : la décision de l'ancien chemin (pour tout le chantier) se défait par lui ; la base recopie l'effacement.
      const { data: resume, error: lu } = await supabase.from("project_triage").select("decided_at").eq("project_id", projectId).maybeSingle();
      if (lu || !resume) return { n, erreur: true };
      const { data: efface, error: e } = await supabase.from("project_triage").delete().eq("project_id", projectId).eq("decided_at", resume.decided_at).select("project_id");
      if (e) console.error("Remettre à trier : décision de l'ancien chemin", { projectId, code: e.code });
      if (e || !efface?.length) return { n, erreur: true };
      return { n: n + 1, erreur: false };
    }
    if (derniere.liasse !== null) return { n, erreur: true };
    if (pour !== null && lignes.some((l) => l.geste === derniere.geste && l.company_id !== pour)) return { n, erreur: true };
    const r = await annulerGesteTri(supabase, derniere.geste);
    if (!r.ok) {
      console.error("Remettre à trier : geste refusé par la base", { projectId, code: r.code });
      return { n, erreur: r.code !== "P0002", retrie: r.code === "P0002" && n === 0 };
    }
    n++;
  }
  return { n, erreur: true };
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
          erreurs.push((await supabase.from("offer_drafts").upsert(copies.brouillons as never, { onConflict: "id", ignoreDuplicates: true })).error);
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
