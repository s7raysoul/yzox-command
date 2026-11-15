import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { bilanReprise, type Bilan, type LignesReprise } from "./reprise";

// Lecture de ce qu'un « Remettre à trier » toucherait, pour plusieurs chantiers d'un coup (page d'un chantier, listes hors des
// étapes) et pour l'action elle-même. Client de l'utilisateur (règles d'accès de l'équipe). Les lignes lues servent aussi de
// copies : en cas d'échec en chemin, l'action les remet telles quelles.

type Client = SupabaseClient<Database>;

export type LectureReprise = { lignes: LignesReprise; copies: { decision: Record<string, unknown> | null; brouillons: Record<string, unknown>[]; messages: Record<string, unknown>[] } };

/**
 * Identifiants par tranche : une liste « Mis de côté » peut compter des centaines de chantiers, et une adresse trop longue
 * (`in.(…)`) est refusée par le serveur de la base (414 au-delà d'environ 200 identifiants).
 */
export const TRANCHE = 100;

/** Une rédaction restée « en cours » plus longtemps (tâche interrompue) ne bloque plus rien. */
export const REDACTION_MAX_MS = 20 * 60_000;

export function tranches<T>(liste: readonly T[], taille = TRANCHE): T[][] {
  const resultat: T[][] = [];
  for (let i = 0; i < liste.length; i += taille) resultat.push(liste.slice(i, i + taille));
  return resultat;
}

type Ligne = Record<string, unknown> & { id: string; project_id: string };

/** Lit une table pour des chantiers, tranche par tranche ; une erreur lève (jamais une liste à moitié lue prise pour entière). */
async function parTranches<T>(ids: readonly string[], lire: (tranche: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const lues = await Promise.all(tranches(ids).map((t) => lire(t)));
  const erreur = lues.find((r) => r.error)?.error;
  if (erreur) throw new Error(`Lecture impossible : ${erreur.message}`);
  return lues.flatMap((r) => r.data ?? []);
}

export async function lireLignesReprise(supabase: Client, ids: readonly string[], maintenant = Date.now()): Promise<Map<string, LectureReprise>> {
  const liste = [...new Set(ids)];
  const resultat = new Map<string, LectureReprise>();
  if (liste.length === 0) return resultat;
  const [triage, brouillons, messages, devis, taches] = await Promise.all([
    parTranches(liste, (t) => supabase.from("project_triage").select("*").in("project_id", t)),
    parTranches(liste, (t) => supabase.from("offer_drafts").select("*").in("project_id", t)),
    parTranches(liste, (t) => supabase.from("project_contacts").select("*").in("project_id", t)),
    parTranches(liste, (t) => supabase.from("quotes").select("project_id").in("project_id", t)),
    supabase.from("jobs").select("type, payload, created_at, started_at").in("type", ["draft", "drafts", "contact"]).in("status", ["queued", "running"]),
  ]);
  if (taches.error) throw new Error(`Lecture impossible : ${taches.error.message}`);
  const idsBrouillons = (brouillons as unknown as Ligne[]).map((b) => b.id);
  const relances = await parTranches(idsBrouillons, (t) => supabase.from("follow_ups").select("draft_id").in("draft_id", t));
  const brouillonDe = new Map((brouillons as unknown as Ligne[]).map((b) => [b.id, b.project_id]));
  // Seules les rédactions récentes comptent : une tâche restée « en cours » (interrompue) ne bloque pas le geste pour toujours.
  const recentes = (taches.data ?? []).filter((t) => maintenant - Date.parse(t.started_at ?? t.created_at) < REDACTION_MAX_MS);
  const duJour = recentes.filter((t) => (t.payload as { projectId?: unknown } | null)?.projectId === undefined).length;
  for (const id of liste) {
    const d = (triage as unknown as Ligne[]).find((t) => t.project_id === id) ?? null;
    const b = (brouillons as unknown as Ligne[]).filter((x) => x.project_id === id);
    const m = (messages as unknown as Ligne[]).filter((x) => x.project_id === id);
    resultat.set(id, {
      lignes: {
        decision: d
          ? {
              decided_at: String(d.decided_at),
              decision: String(d.decision),
              reason: (d.reason as string | null) ?? null,
              note: (d.note as string | null) ?? null,
              snooze_until: (d.snooze_until as string | null) ?? null,
              snooze_until_permit: d.snooze_until_permit === true,
            }
          : null,
        brouillons: b.map((x) => ({ id: x.id, kind: String(x.kind), status: String(x.status), sent_at: (x.sent_at as string | null) ?? null, updated_at: String(x.updated_at), send_error: (x.send_error as string | null) ?? null })),
        messages: m.map((x) => ({ id: x.id, status: String(x.status), sent_at: (x.sent_at as string | null) ?? null, updated_at: String(x.updated_at) })),
        devis: (devis as { project_id: string | null }[]).filter((q) => q.project_id === id).length,
        relances: (relances as { draft_id: string | null }[]).filter((r) => brouillonDe.get(r.draft_id ?? "") === id).length,
        redactionChantier: recentes.filter((t) => (t.payload as { projectId?: unknown } | null)?.projectId === id).length,
        redactionDuJour: duJour,
      },
      copies: { decision: d, brouillons: b, messages: m },
    });
  }
  return resultat;
}

/** Le bilan de chaque chantier, tel que l'écran le montre (la décision lue maintenant est celle affichée). */
export async function lireReprises(supabase: Client, ids: readonly string[]): Promise<Map<string, Bilan>> {
  const lues = await lireLignesReprise(supabase, ids);
  return new Map([...lues].map(([id, l]) => [id, bilanReprise(l.lignes, null)]));
}
