import type { SupabaseClient } from "@supabase/supabase-js";
import { lireChantier } from "@/chantiers/lecture";
import type { Liste } from "@/chantiers/rail";
import type { Database } from "@/lib/database.types";
import { appliquerReprise, bilanReprise, BROUILLONS_SUPPRIMABLES, MESSAGES_SUPPRIMABLES, type Annonce } from "./reprise";
import { lireLignesReprise } from "./reprise-lecture";

// Le cœur de « Remettre à trier », côté serveur, avec le client donné. Module ordinaire (pas une action) : seule l'action
// remettreATrier (actions.ts, qui vérifie l'utilisateur et l'entreprise) l'appelle ; les tests lui passent un faux client.

type Client = SupabaseClient<Database>;

/** Où est le chantier après une remise à trier : la liste relue (étape ou état hors du rail), ou null s'il n'est plus sur aucune. */
export type ApresReprise = { error: string } | { liste: Liste | null; relu: boolean };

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
  let lue;
  try {
    lue = (await lireLignesReprise(supabase, [projectId])).get(projectId)!;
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
      supprimerDecision: async () => {
        const { data, error } = await supabase.from("project_triage").delete().eq("project_id", projectId).eq("decided_at", bilan.decidedAt).select("project_id");
        if (error) console.error("Remettre à trier : suppression de la décision", { projectId, code: error.code });
        return { n: data?.length ?? 0, erreur: Boolean(error) };
      },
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
      remettre: async ({ decision, messages, brouillons }) => {
        const erreurs: unknown[] = [];
        if (messages && copies.messages.length > 0) erreurs.push((await supabase.from("project_contacts").upsert(copies.messages as never, { onConflict: "id", ignoreDuplicates: true })).error);
        if (brouillons && copies.brouillons.length > 0) {
          erreurs.push((await supabase.from("offer_drafts").upsert(copies.brouillons as never, { onConflict: "id", ignoreDuplicates: true })).error);
          for (const b of copies.brouillons) {
            if (typeof b.contact_id !== "string") continue;
            erreurs.push((await supabase.from("offer_drafts").update({ contact_id: b.contact_id } as never).eq("id", String(b.id)).is("contact_id", null)).error);
          }
        }
        if (decision && copies.decision) erreurs.push((await supabase.from("project_triage").upsert(copies.decision as never, { onConflict: "project_id", ignoreDuplicates: true })).error);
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
    const apres = await lireChantier(supabase, projectId, entreprise ? [entreprise] : null);
    return { liste: apres?.liste ?? null, relu: true };
  } catch {
    // Écrit, mais la relecture a manqué : la page se relit d'elle-même ; on ne devine pas la liste.
    return { liste: null, relu: false };
  }
}
