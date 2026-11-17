import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { REDACTION_RECENTE_MS } from "@/triage/lettres";
import { bilanReprise, decisionSignature, type Bilan, type LignesReprise } from "./reprise";

// Lecture de ce qu'un « Remettre à trier » toucherait, pour plusieurs chantiers d'un coup (page d'un chantier, listes hors des
// étapes) et pour l'action elle-même. Client de l'utilisateur (règles d'accès de l'équipe). Les lettres lues servent aussi de
// copies : en cas d'échec en chemin, l'action les remet telles quelles.
//
// Portée (pour) : une entreprise (ses décisions, ses lettres et ses offres, ses devis), ou null pour tout le groupe. Les
// décisions se lisent dans project_company_triage (une ligne par entreprise, ou pour tout le chantier).

type Client = SupabaseClient<Database>;

export type LectureReprise = {
  lignes: LignesReprise;
  copies: { brouillons: Record<string, unknown>[]; messages: Record<string, unknown>[] };
};

/**
 * Identifiants par tranche : une liste « Mis de côté » peut compter des centaines de chantiers, et une adresse trop longue
 * (`in.(…)`) est refusée par le serveur de la base (414 au-delà d'environ 200 identifiants).
 */
export const TRANCHE = 100;

/** Une rédaction restée « en cours » plus longtemps (tâche interrompue) ne bloque plus rien. */
export const REDACTION_MAX_MS = REDACTION_RECENTE_MS;

export function tranches<T>(liste: readonly T[], taille = TRANCHE): T[][] {
  const resultat: T[][] = [];
  for (let i = 0; i < liste.length; i += taille) resultat.push(liste.slice(i, i + taille));
  return resultat;
}

type Ligne = Record<string, unknown> & { id: string; project_id: string };

/** Une décision du Tri telle que la lecture la prend. */
export type LigneDecision = {
  project_id: string;
  company_id: string | null;
  decision: string;
  cochees: string[] | null;
  reason: string | null;
  note: string | null;
  snooze_until: string | null;
  snooze_until_permit: boolean;
  liasse: string | null;
  geste: string;
  origine: string;
  decided_at: string;
};

export const REFUS_MESSAGE_COMMUN = "Une lettre commune à plusieurs entreprises existe pour ce chantier : choisissez « Toutes » en haut de l'écran pour le remettre à trier.";

/**
 * Les décisions qu'une remise à trier défait pour cette portée (module pur) : pour une entreprise, celle qui vaut pour elle
 * (sa ligne, sinon la ligne pour tout le chantier si elle la concerne) ; pour tout le groupe, toutes les lignes du chantier.
 * La base retire exactement celles-là (tri_retirer_decision), même mises de côté en bloc avec d'autres chantiers, même prises
 * pour plusieurs entreprises d'un geste ou pour tout le chantier : plus de refus pour ces cas.
 */
export function decisionsDeLaPortee(toutes: readonly LigneDecision[], pour: string | null): { vues: LigneDecision[]; refus: string | null } {
  if (pour === null) return { vues: [...toutes], refus: null };
  const sienne = toutes.find((l) => l.company_id === pour);
  if (sienne) return { vues: [sienne], refus: null };
  const chantier = toutes.find((l) => l.company_id === null);
  const laConcerne = chantier && !(chantier.decision === "garder" && (chantier.cochees ?? []).length > 0 && !(chantier.cochees ?? []).includes(pour));
  return { vues: laConcerne ? [chantier] : [], refus: null };
}

/** Lit une table pour des chantiers, tranche par tranche ; une erreur lève (jamais une liste à moitié lue prise pour entière). */
async function parTranches<T>(ids: readonly string[], lire: (tranche: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const lues = await Promise.all(tranches(ids).map((t) => lire(t)));
  const erreur = lues.find((r) => r.error)?.error;
  if (erreur) throw new Error(`Lecture impossible : ${erreur.message}`);
  return lues.flatMap((r) => r.data ?? []);
}

export async function lireLignesReprise(supabase: Client, ids: readonly string[], pour: string | null = null, maintenant = Date.now()): Promise<Map<string, LectureReprise>> {
  const liste = [...new Set(ids)];
  const resultat = new Map<string, LectureReprise>();
  if (liste.length === 0) return resultat;
  const [triage, brouillons, messages, devis, taches] = await Promise.all([
    parTranches(liste, (t) =>
      supabase
        .from("project_company_triage")
        .select("project_id, company_id, decision, cochees, reason, note, snooze_until, snooze_until_permit, liasse, geste, origine, decided_at")
        .in("project_id", t),
    ),
    parTranches(liste, (t) => supabase.from("offer_drafts").select("*").in("project_id", t)),
    parTranches(liste, (t) => supabase.from("project_contacts").select("*").in("project_id", t)),
    parTranches(liste, (t) => supabase.from("quotes").select("project_id, company_id").in("project_id", t)),
    supabase.from("jobs").select("type, payload, created_at, started_at").in("type", ["draft", "drafts", "contact"]).in("status", ["queued", "running"]),
  ]);
  if (taches.error) throw new Error(`Lecture impossible : ${taches.error.message}`);
  const lesBrouillons = (brouillons as unknown as Ligne[]).filter((b) => pour === null || b.company_id === pour);
  // Le nom des entreprises dont l'offre est déposée : le refus le dit (« L'offre de MS Charpente est déposée »).
  const deposees = [...new Set(lesBrouillons.filter((b) => b.depose_le).map((b) => String(b.company_id)))];
  const { data: noms } = deposees.length > 0 ? await supabase.from("companies").select("id, name, short_name").in("id", deposees) : { data: [] };
  const nomDe = new Map((noms ?? []).map((c) => [c.id, c.short_name?.trim() || c.name]));
  const idsBrouillons = lesBrouillons.map((b) => b.id);
  const relances = await parTranches(idsBrouillons, (t) => supabase.from("follow_ups").select("draft_id").in("draft_id", t));
  const brouillonDe = new Map(lesBrouillons.map((b) => [b.id, b.project_id]));
  // Seules les rédactions récentes comptent : une tâche restée « en cours » (interrompue) ne bloque pas le geste pour toujours.
  const recentes = (taches.data ?? []).filter((t) => maintenant - Date.parse(t.started_at ?? t.created_at) < REDACTION_MAX_MS);
  const duJour = recentes.filter((t) => (t.payload as { projectId?: unknown } | null)?.projectId === undefined).length;
  for (const id of liste) {
    const { vues, refus } = decisionsDeLaPortee(
      (triage as unknown as LigneDecision[]).filter((t) => t.project_id === id),
      pour,
    );
    const derniere = [...vues].sort((a, b) => Date.parse(b.decided_at) - Date.parse(a.decided_at))[0] ?? null;
    const b = lesBrouillons.filter((x) => x.project_id === id);
    const tousMessages = (messages as unknown as Ligne[]).filter((x) => x.project_id === id);
    const m = pour === null ? tousMessages : tousMessages.filter((x) => Array.isArray(x.company_ids) && (x.company_ids as string[]).includes(pour));
    // Pour une entreprise : une lettre commune à plusieurs ne se supprime pas pour elle seule.
    const partage = pour !== null && m.some((x) => (x.company_ids as string[]).length > 1);
    resultat.set(id, {
      lignes: {
        decision: derniere
          ? {
              decided_at: String(derniere.decided_at),
              decision: String(derniere.decision),
              reason: derniere.reason ?? null,
              note: derniere.note ?? null,
              snooze_until: derniere.snooze_until ?? null,
              snooze_until_permit: derniere.snooze_until_permit === true,
            }
          : null,
        decisions: vues.map(decisionSignature),
        pour,
        refusPortee: refus ?? (partage ? REFUS_MESSAGE_COMMUN : null),
        brouillons: b.map((x) => ({ id: x.id, kind: String(x.kind), status: String(x.status), sent_at: (x.sent_at as string | null) ?? null, updated_at: String(x.updated_at), send_error: (x.send_error as string | null) ?? null, channel: (x.channel as string | null) ?? null, depose_le: (x.depose_le as string | null) ?? null, outcome: (x.outcome as string | null) ?? null, entreprise: nomDe.get(String(x.company_id)) ?? null })),
        messages: m.map((x) => ({ id: x.id, status: String(x.status), sent_at: (x.sent_at as string | null) ?? null, updated_at: String(x.updated_at) })),
        devis: (devis as { project_id: string | null; company_id: string | null }[]).filter((q) => q.project_id === id && (pour === null || q.company_id === pour)).length,
        relances: (relances as { draft_id: string | null }[]).filter((r) => brouillonDe.get(r.draft_id ?? "") === id).length,
        redactionChantier: recentes.filter((t) => (t.payload as { projectId?: unknown } | null)?.projectId === id).length,
        redactionDuJour: duJour,
      },
      copies: { brouillons: b, messages: m },
    });
  }
  return resultat;
}

/**
 * Le bilan de chaque chantier, tel que l'écran le montre (la décision lue maintenant est celle affichée), pour cette portée.
 * Sans portée donnée : l'entreprise choisie sur l'appareil (choix de l'en-tête), sinon tout le groupe.
 */
export async function lireReprises(supabase: Client, ids: readonly string[], pour?: string | null): Promise<Map<string, Bilan>> {
  const portee = pour !== undefined ? pour : ((await (await import("@/companies/choix-serveur")).getChoix())?.id ?? null);
  const lues = await lireLignesReprise(supabase, ids, portee);
  return new Map([...lues].map(([id, l]) => [id, bilanReprise(l.lignes, null)]));
}
