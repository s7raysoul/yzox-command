import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { bilanReprise, type Bilan, type LignesReprise } from "./reprise";

// Lecture de ce qu'un « Remettre à trier » toucherait, pour plusieurs chantiers d'un coup (page d'un chantier, listes hors des
// étapes) et pour l'action elle-même. Client de l'utilisateur (règles d'accès de l'équipe). Les lignes lues servent aussi de
// copies : en cas d'échec en chemin, l'action les remet telles quelles.

type Client = SupabaseClient<Database>;

export type LectureReprise = { lignes: LignesReprise; copies: { decision: Record<string, unknown> | null; brouillons: Record<string, unknown>[]; messages: Record<string, unknown>[] } };

export async function lireLignesReprise(supabase: Client, ids: readonly string[]): Promise<Map<string, LectureReprise>> {
  const liste = [...new Set(ids)];
  const resultat = new Map<string, LectureReprise>();
  if (liste.length === 0) return resultat;
  const [triage, brouillons, messages, devis, taches] = await Promise.all([
    supabase.from("project_triage").select("*").in("project_id", liste),
    supabase.from("offer_drafts").select("*").in("project_id", liste),
    supabase.from("project_contacts").select("*").in("project_id", liste),
    supabase.from("quotes").select("project_id").in("project_id", liste),
    supabase.from("jobs").select("payload").in("type", ["draft", "drafts", "contact"]).in("status", ["queued", "running"]),
  ]);
  const erreur = triage.error ?? brouillons.error ?? messages.error ?? devis.error ?? taches.error;
  if (erreur) throw new Error(`Lecture impossible : ${erreur.message}`);
  const idsBrouillons = (brouillons.data ?? []).map((b) => b.id);
  const relances = idsBrouillons.length > 0 ? await supabase.from("follow_ups").select("draft_id").in("draft_id", idsBrouillons) : { data: [], error: null };
  if (relances.error) throw new Error(`Lecture impossible : ${relances.error.message}`);
  const brouillonDe = new Map((brouillons.data ?? []).map((b) => [b.id, b.project_id]));
  for (const id of liste) {
    const d = (triage.data ?? []).find((t) => t.project_id === id) ?? null;
    const b = (brouillons.data ?? []).filter((x) => x.project_id === id);
    const m = (messages.data ?? []).filter((x) => x.project_id === id);
    // Une rédaction « tous les brouillons du jour » (drafts) peut toucher n'importe quel chantier : elle compte pour tous.
    const redactions = (taches.data ?? []).filter((t) => {
      const p = (t.payload ?? {}) as { projectId?: unknown };
      return p.projectId === id || p.projectId === undefined;
    }).length;
    resultat.set(id, {
      lignes: {
        decision: d ? { decided_at: d.decided_at, decision: d.decision } : null,
        brouillons: b.map((x) => ({ id: x.id, kind: x.kind, status: x.status, sent_at: x.sent_at })),
        messages: m.map((x) => ({ id: x.id, status: x.status, sent_at: x.sent_at })),
        devis: (devis.data ?? []).filter((q) => q.project_id === id).length,
        relances: (relances.data ?? []).filter((r) => brouillonDe.get(r.draft_id ?? "") === id).length,
        redactions,
      },
      copies: { decision: d as Record<string, unknown> | null, brouillons: b as Record<string, unknown>[], messages: m as Record<string, unknown>[] },
    });
  }
  return resultat;
}

/** Le bilan de chaque chantier, tel que l'écran le montre (la décision lue maintenant est celle affichée). */
export async function lireReprises(supabase: Client, ids: readonly string[]): Promise<Map<string, Bilan>> {
  const lues = await lireLignesReprise(supabase, ids);
  return new Map([...lues].map(([id, l]) => [id, bilanReprise(l.lignes, null)]));
}
