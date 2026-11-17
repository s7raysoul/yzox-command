import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { retirerDecisionTri } from "@/triage/gestes";

// « Écarter ce message » (message commun) : il ne partira pas, et le chantier revient dans la file du tri. Sans Next : l'action
// ignoreContact (projets/[id]/contact/actions.ts) l'appelle puis revalide ; les tests l'appellent avec un faux client.

type Client = SupabaseClient<Database>;

/**
 * Le message est écarté (jamais un message parti). La décision « garder » qui retient le chantier hors de la file est retirée
 * par la base (tri_retirer_decision pour tout le chantier, qui rend aussi les brouillons individuels mis de côté au profit du
 * message commun, et retire les copies « recopie » de cette décision) : un message commun vient de l'ancien Tri, sa décision
 * vaut pour tout le chantier. Si une entreprise a décidé seule depuis (origine « entreprise »), rien n'est retiré. Aucune
 * écriture directe de project_triage ; un refus de la base (55000) est dit en clair.
 */
export async function ecarterLeMessage(supabase: Client, contactId: string): Promise<{ error?: string; message?: string; projectId?: string; retire?: boolean }> {
  const { data, error } = await supabase.from("project_contacts").update({ status: "ignore" }).eq("id", contactId).neq("status", "envoye").select("project_id");
  if (error) return { error: "Enregistrement impossible." };
  if (!data?.length) return { error: "Ce message est déjà parti." };
  const projectId = data[0].project_id;
  const [{ data: triage, error: triageError }, { data: parEntreprise, error: entrepriseError }] = await Promise.all([
    supabase.from("project_triage").select("decision").eq("project_id", projectId).maybeSingle(),
    supabase.from("project_company_triage").select("id").eq("project_id", projectId).eq("origine", "entreprise").limit(1),
  ]);
  // Une lecture manquée : rien n'est retiré, et l'écran le dit (le message, lui, est écarté).
  if (triageError || entrepriseError) {
    return { message: "Message écarté. La décision du tri n'a pas pu être lue : rechargez la page, puis remettez le chantier à trier si besoin.", projectId, retire: false };
  }
  if (triage?.decision !== "garder") return { message: "Message écarté : le chantier revient dans le tri.", projectId, retire: false };
  if ((parEntreprise ?? []).length > 0) {
    return {
      message: "Message écarté. Le chantier reste gardé (une entreprise l'a décidé seule) : remettez-le à trier depuis sa page si besoin.",
      projectId,
      retire: false,
    };
  }
  const r = await retirerDecisionTri(supabase, projectId, null);
  if (r.ok) return { message: REVIENT, projectId, retire: true };
  // Un refus : jamais dit « reste gardé » sans relire l'état. Un refus accentué de la base peut arriver sans code (« Something
  // went wrong », refus-de-la-base.md) : P0002 (plus rien à retirer, donc réussi) et 55000 (vraiment retenu) se ressemblent
  // alors. La décision relue tranche : plus « garder », le chantier est revenu dans le tri.
  const { data: apres, error: relue } = await supabase.from("project_triage").select("decision").eq("project_id", projectId).maybeSingle();
  if (!relue && apres?.decision !== "garder") return { message: REVIENT, projectId, retire: true };
  if (relue) return { message: "Message écarté. La décision du tri n'a pas pu être relue : rechargez la page, puis remettez le chantier à trier si besoin.", projectId, retire: false };
  // Toujours gardé : la raison de la base quand elle est arrivée (55000 : une lettre partie, un autre message commun, un devis,
  // des copies encore là), sinon ce qu'il faut faire.
  if (r.code) return { message: `Message écarté. Le chantier reste gardé : ${r.error}`, projectId, retire: false };
  return { message: RAISON_NON_LUE, projectId, retire: false };
}

const REVIENT = "Message écarté : le chantier revient dans le tri.";
export const RAISON_NON_LUE = "Message écarté. Le chantier reste gardé, sans que la raison ait pu être lue : ouvrez sa page pour voir ce qui le retient, puis remettez-le à trier si besoin.";
