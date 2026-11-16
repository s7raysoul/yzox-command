import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { REDACTION_RECENTE_MS } from "@/triage/lettres";

// Les lettres jamais modifiées de l'ancienne version, réécrites au moment du « Garder » (décision du patron du 16.11.2026, « La
// réécrire à ce moment-là »), sans Next : la règle qui dit qu'une lettre n'a jamais été touchée, à coup sûr ; dans le doute,
// elle n'est pas réécrite.
//
// La date d'enregistrement d'une lettre (updated_at) est reposée par la base à CHAQUE écriture de la ligne (déclencheur
// offer_drafts_updated_at), quelle qu'elle soit : texte modifié, passage rempli, destinataire corrigé, canal, statut, envoi,
// dépôt, attribution, carte reportée. Une lettre dont la date d'enregistrement est encore exactement celle de sa création n'a
// donc jamais été écrite depuis sa rédaction. Le reste ne fait que confirmer (jamais partie, jamais déposée, rien de repris de
// la carte…), et l'absence de l'aide-mémoire dit qu'elle a été écrite avec l'ancienne consigne : réécrite une fois, elle porte
// l'aide-mémoire et une nouvelle date, elle ne l'est plus jamais.

/** Ce que la règle lit d'une lettre (les colonnes absentes d'une base plus ancienne comptent comme vides). */
export type LettreLue = {
  status: string;
  created_at: string;
  updated_at: string;
  content: unknown;
  sent_at?: string | null;
  send_error?: string | null;
  outcome?: string | null;
  next_action_on?: string | null;
  assigned_to?: string | null;
  contact_id?: string | null;
  group_member?: boolean | null;
  depose_le?: string | null;
  ouverte_messagerie_le?: string | null;
  /** La date du premier export en Word (lettre_exportee, migration 20261116200000) : une lettre exportée est touchée. */
  exportee_le?: string | null;
  repris_de_la_carte?: unknown;
};

/** Ce que l'écran dit d'une lettre réécrite. */
export const REECRITE = "Réécrite avec la nouvelle mise en forme";

/**
 * La lettre n'a jamais été touchée par un humain, et elle est de l'ancienne version : brouillon, date d'enregistrement égale à
 * la création (exactement, au millionième de seconde), jamais partie, réservée, postée, déposée, ouverte dans la messagerie,
 * attribuée, liée à un message commun ni suivie, rien de repris de la carte, et écrite sans aide-mémoire (ancienne consigne).
 */
export function jamaisTouchee(l: LettreLue): boolean {
  if (l.status !== "brouillon") return false;
  if (typeof l.created_at !== "string" || l.created_at === "" || l.updated_at !== l.created_at) return false;
  const vides = [l.sent_at, l.send_error, l.outcome, l.next_action_on, l.assigned_to, l.contact_id, l.depose_le, l.ouverte_messagerie_le, l.exportee_le];
  if (vides.some((v) => v !== null && v !== undefined)) return false;
  if (l.group_member === true) return false;
  if (l.repris_de_la_carte !== undefined && l.repris_de_la_carte !== null && !(Array.isArray(l.repris_de_la_carte) && l.repris_de_la_carte.length === 0)) return false;
  const c = l.content;
  if (!c || typeof c !== "object" || Array.isArray(c)) return false;
  return !Object.hasOwn(c, "aide_memoire");
}

/**
 * Une réécriture de cette lettre attend-elle en file, ou tourne-t-elle (tâche « draft » avec reecrire, depuis moins de
 * REDACTION_RECENTE_MS : une tâche restée bloquée ne retient rien pour toujours) ? Une écriture automatique attend alors sa fin
 * (sinon la réécriture, qui vérifie la date d'enregistrement, échouerait). Une lecture manquée : on le croit.
 */
export async function reecritureEnFile(supabase: SupabaseClient<Database>, projectId: string, companyId: string, maintenant = Date.now()): Promise<boolean> {
  const { data: taches, error } = await supabase
    .from("jobs")
    .select("payload, created_at, started_at")
    .eq("type", "draft")
    .in("status", ["queued", "running"])
    .eq("payload->>projectId", projectId)
    .eq("payload->>companyId", companyId);
  if (error) return true;
  const recente = (t: { created_at: string; started_at: string | null }) => maintenant - Date.parse(t.started_at ?? t.created_at) < REDACTION_RECENTE_MS;
  return (taches ?? []).some((t) => (t.payload as { reecrire?: unknown } | null)?.reecrire === true && recente(t));
}

/**
 * La lettre a-t-elle été réécrite au « Garder » ? La tâche de rédaction qui l'a réécrite la nomme (result.lettreReecrite) :
 * rend le moment de la dernière réécriture, ou null (jamais réécrite, ou lecture impossible : l'écran ne dit rien).
 */
export async function lireReecriture(supabase: SupabaseClient<Database>, draftId: string): Promise<{ le: string } | null> {
  const { data, error } = await supabase
    .from("jobs")
    .select("finished_at, created_at")
    .eq("type", "draft")
    .eq("status", "done")
    .eq("result->>lettreReecrite", draftId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  return { le: data.finished_at ?? data.created_at };
}

/**
 * Un export en Word compte comme une retouche (relecture du 16.11.2026, R2) : la lettre exportée a peut-être été envoyée ou
 * imprimée à la main, elle n'est plus jamais réécrite. La base garde la date du premier export (lettre_exportee, migration
 * 20261116200000), sans changer la date d'enregistrement (« mis à jour il y a… » ne bouge pas). Aucune erreur n'est avalée :
 * son code est noté dans le journal, et la réponse dit que la note n'a pas pu être posée (l'export part quand même).
 */
export async function noterExportWord(supabase: SupabaseClient<Database>, draftId: string): Promise<{ notee: true } | { notee: false; code: string }> {
  try {
    const { error } = await supabase.rpc("lettre_exportee", { p_draft: draftId });
    if (!error) return { notee: true };
    const code = error.code || "inconnu";
    console.error("Export en Word : la note n'a pas pu être posée", { draftId, code, message: error.message });
    return { notee: false, code };
  } catch (e) {
    console.error("Export en Word : la note n'a pas pu être posée", { draftId, code: "reseau", message: (e as Error).message });
    return { notee: false, code: "reseau" };
  }
}

/** Les entreprises dont la lettre (plan « existe ») est à regarder pour une réécriture : ni geste inchangé, ni rédaction en cours. */
export function entreprisesAReecrire(ids: readonly string[], plan: ReadonlyMap<string, string>, redigees: ReadonlySet<string>, inchange: boolean): string[] {
  if (inchange) return [];
  return ids.filter((id) => plan.get(id) === "existe" && !redigees.has(id));
}

/**
 * Lance la réécriture (tâche « draft », reecrire, avec la date d'enregistrement lue) des lettres jamais touchées de ces
 * entreprises sur ce chantier ; une lecture manquée : rien. lancer : startJob (les tests en passent un faux). Rend le nombre lancé.
 */
export async function lancerLesReecritures(
  supabase: SupabaseClient<Database>,
  projectId: string,
  companyIds: readonly string[],
  lancer: (payload: { projectId: string; companyId: string; reecrire: true; lu: string }) => Promise<unknown>,
  redigees: ReadonlySet<string> = new Set(),
): Promise<number> {
  if (companyIds.length === 0) return 0;
  const { data, error } = await supabase.from("offer_drafts").select("*").eq("project_id", projectId).in("company_id", [...companyIds]);
  if (error) return 0;
  let n = 0;
  for (const b of data ?? []) {
    if (!jamaisTouchee(b) || redigees.has(b.company_id)) continue;
    try {
      await lancer({ projectId, companyId: b.company_id, reecrire: true, lu: b.updated_at });
      n++;
    } catch (e) {
      console.error("Garder : réécriture de la lettre impossible", { projectId, companyId: b.company_id, erreur: (e as Error).message });
    }
  }
  return n;
}
