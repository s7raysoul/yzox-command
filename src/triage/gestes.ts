import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { phraseErreurTri } from "./erreurs";

// Les gestes du Tri passent par les fonctions de la base (migration 20261115150000) : tri_decider (garder, écarter, plus tard,
// pour une ou plusieurs entreprises d'un chantier), tri_annuler_geste (défaire un geste entier, d'après son identifiant) et
// tri_mettre_de_cote (un groupe en bloc). Plus aucune écriture directe dans project_triage : la base tient elle-même son résumé
// pour l'ancien chemin. Module serveur ordinaire (pas une action) : client de l'utilisateur connecté (les fonctions refusent la
// clé de service). Chaque refus est rendu en une phrase simple (erreurs.ts).

type Client = SupabaseClient<Database>;

export type DecisionTri = "garder" | "ecarter" | "plus_tard";
export type RaisonTri = "trop_petit" | "trop_loin" | "pas_notre_metier" | "deja_attribue" | "carnet_plein" | "delai_trop_court" | "autre";

/** La décision d'avant d'une entreprise, telle que tri_decider la rend (pour : sa ligne à elle, ou celle de tout le chantier). */
export type Avant = { pour: "entreprise" | "chantier"; decision: string; decidedBy: string | null; decidedAt: string | null };

export type Decide = {
  ok: true;
  /** L'identifiant du geste : « Annuler » le rend tel quel à tri_annuler_geste. */
  geste: string;
  decidedAt: string;
  /** Le même geste redemandé à la suite : rien n'a été réécrit (même identifiant). */
  inchange: boolean;
  lignes: { companyId: string; decision: string; avant: Avant | null; brouillonsEcartes: number }[];
  /**
   * Sans écraser (migration 20261115270000, p_sans_ecraser) : les entreprises pour qui le geste s'est écrit, et celles laissées
   * parce qu'elles avaient déjà une décision en vigueur (rien n'a changé pour elles). Sans le paramètre : ecrites = toutes.
   */
  ecrites: string[];
  laissees: string[];
};

/**
 * Sans écraser (migration 20261115270000) dès que le geste vise plusieurs entreprises (« Toutes ») : une décision prise
 * entre-temps pour l'une d'elles n'est jamais écrasée. Une seule entreprise visée (choisie en haut, ou « Changer ») : le patron
 * change sciemment sa décision, le geste l'écrit comme avant.
 */
export function sansEcraserPour(ids: readonly string[]) {
  return ids.length > 1;
}

/** Toutes les entreprises visées avaient déjà décidé : rien n'a changé, aucun « Annuler ». */
export const TOUTES_AVAIENT_DECIDE = "Toutes avaient déjà décidé : rien n'a changé.";

/** Sans écraser : toutes les entreprises visées avaient déjà décidé ; rien n'est écrit, aucun geste à annuler. */
export type ToutLaisse = { ok: true; toutLaisse: true; laissees: string[] };

export type Refus = { ok: false; error: string; code: string | null };

const texte = (v: unknown) => (typeof v === "string" ? v : null);

/** Lit la réponse de tri_decider ; null si elle n'a pas la forme attendue. */
export function lireDecide(data: unknown): Omit<Decide, "ok"> | Omit<ToutLaisse, "ok"> | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const r = data as Record<string, unknown>;
  const ids = (v: unknown) => (Array.isArray(v) ? v.flatMap((x) => (typeof x === "string" ? [x] : [])) : null);
  const laissees = ids(r.laissees) ?? [];
  // Toutes laissées : geste nul, lignes vides.
  if (r.geste === null && laissees.length > 0) return { toutLaisse: true, laissees };
  const geste = texte(r.geste);
  const decidedAt = texte(r.decided_at);
  if (!geste || !decidedAt || !Array.isArray(r.lignes)) return null;
  const lignes: Decide["lignes"] = [];
  for (const brut of r.lignes as unknown[]) {
    const l = (brut ?? {}) as Record<string, unknown>;
    const companyId = texte(l.company_id);
    if (!companyId) return null;
    const a = l.avant && typeof l.avant === "object" ? (l.avant as Record<string, unknown>) : null;
    lignes.push({
      companyId,
      decision: texte(l.decision) ?? "",
      avant: a
        ? { pour: a.pour === "chantier" ? "chantier" : "entreprise", decision: texte(a.decision) ?? "", decidedBy: texte(a.decided_by), decidedAt: texte(a.decided_at) }
        : null,
      brouillonsEcartes: Number(l.brouillons_ecartes) || 0,
    });
  }
  // ecrites absent (réponse d'avant la 270000) : toutes les entreprises des lignes.
  const ecrites = ids(r.ecrites) ?? lignes.map((l) => l.companyId);
  return { geste, decidedAt, inchange: r.inchange === true, lignes, ecrites, laissees };
}

/**
 * Garder, écarter (motif, précision) ou reporter (date, ou permis délivré pour Vaud) un chantier pour ces entreprises. Avec
 * sansEcraser, seulement pour celles sans décision en vigueur au moment de l'écriture (ToutLaisse si aucune).
 */
export async function deciderTri(
  supabase: Client,
  args: {
    projectId: string;
    companyIds: readonly string[];
    decision: DecisionTri;
    reason?: RaisonTri | null;
    note?: string | null;
    snoozeUntil?: string | null;
    permit?: boolean;
    /** Ne pas écraser une décision prise entre-temps (geste pour plusieurs entreprises, « Toutes »). */
    sansEcraser?: boolean;
  },
): Promise<Decide | ToutLaisse | Refus> {
  const { data, error } = await supabase.rpc("tri_decider", {
    p_project_id: args.projectId,
    p_company_ids: [...args.companyIds],
    p_decision: args.decision,
    ...(args.reason ? { p_reason: args.reason } : {}),
    ...(args.note ? { p_note: args.note } : {}),
    ...(args.snoozeUntil ? { p_snooze_until: args.snoozeUntil } : {}),
    ...(args.permit ? { p_snooze_permit: true } : {}),
    ...(args.sansEcraser ? { p_sans_ecraser: true } : {}),
  });
  if (error) return { ok: false, error: phraseErreurTri(error, "decider"), code: error.code ?? null };
  const lu = lireDecide(data);
  if (!lu) return { ok: false, error: phraseErreurTri(null), code: null };
  return { ok: true, ...lu };
}

export type Annule = { ok: true; n: number; deja: number; brouillonsRendus: number; chantiers: string[] };

/** Défait un geste entier (tri_decider ou mise de côté) d'après son identifiant ; ses brouillons mis de côté reviennent. */
export async function annulerGesteTri(supabase: Client, geste: string): Promise<Annule | Refus> {
  const { data, error } = await supabase.rpc("tri_annuler_geste", { p_geste: geste });
  if (error) return { ok: false, error: phraseErreurTri(error, "annuler"), code: error.code ?? null };
  const r = (data ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    n: Number(r.n) || 0,
    deja: Number(r.deja) || 0,
    brouillonsRendus: Number(r.brouillons_rendus) || 0,
    chantiers: Array.isArray(r.chantiers) ? (r.chantiers as unknown[]).flatMap((x) => (typeof x === "string" ? [x] : [])) : [],
  };
}

export type MisDeCote = { ok: true; liasse: string | null; n: number; lignes: number; ignores: number };

/** Met de côté en bloc un groupe du Tri, pour ces entreprises (null : toutes celles du chantier encore dans le groupe). */
export async function mettreDeCoteTri(
  supabase: Client,
  regle: "autre_metier" | "sans_contact",
  projectIds: readonly string[],
  companyIds: readonly string[] | null,
): Promise<MisDeCote | Refus> {
  const { data, error } = await supabase.rpc("tri_mettre_de_cote", {
    p_regle: regle,
    p_project_ids: [...projectIds],
    ...(companyIds ? { p_company_ids: [...companyIds] } : {}),
  });
  if (error) return { ok: false, error: phraseErreurTri(error, "mettre_de_cote"), code: error.code ?? null };
  const r = (data ?? {}) as Record<string, unknown>;
  return { ok: true, liasse: texte(r.liasse), n: Number(r.n) || 0, lignes: Number(r.lignes) || 0, ignores: Number(r.ignores) || 0 };
}

export const ECARTEZ_LE_MESSAGE_COMMUN = "Écartez d'abord le message commun de ce chantier.";

/** Un message commun du chantier (de cette entreprise, ou de n'importe laquelle) encore ouvert : ni écarté, ni parti. */
async function messageCommunOuvert(supabase: Client, projectId: string, entreprise: string | null) {
  let q = supabase.from("project_contacts").select("id").eq("project_id", projectId).in("status", ["preparation", "pret", "a_imprimer", "erreur"]);
  if (entreprise) q = q.contains("company_ids", [entreprise]);
  const { data, error } = await q.limit(1);
  return !error && (data ?? []).length > 0;
}

export type Retrait = { ok: true; retirees: number; recopiees: number; brouillonsRendus: number };

/**
 * Retire la décision d'une entreprise sur un seul chantier (null : de toutes ses entreprises), même mis de côté en bloc avec
 * d'autres (tri_retirer_decision, migration 20261115220000) : le chantier redevient à trier pour elle ; les lettres que cette
 * décision avait mises de côté reviennent (brouillonsRendus). Refus 55000 (une lettre partie, un message commun, un devis)
 * dit en clair.
 */
export async function retirerDecisionTri(supabase: Client, projectId: string, entreprise: string | null): Promise<Retrait | Refus> {
  const { data, error } = await supabase.rpc("tri_retirer_decision", { p_projet: projectId, ...(entreprise ? { p_entreprise: entreprise } : {}) });
  if (error) {
    // 55000 : la base ne dit pas laquelle des causes ; un message commun encore ouvert (ni écarté, ni parti) se dit avec ce
    // qu'il faut faire.
    if (error.code === "55000" && (await messageCommunOuvert(supabase, projectId, entreprise))) {
      return { ok: false, error: ECARTEZ_LE_MESSAGE_COMMUN, code: error.code };
    }
    return { ok: false, error: phraseErreurTri(error, "decider"), code: error.code ?? null };
  }
  const r = (data ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    retirees: Array.isArray(r.retirees) ? r.retirees.length : 0,
    recopiees: Number(r.recopiees) || 0,
    brouillonsRendus: Number(r.brouillons_rendus) || 0,
  };
}

/** « 1 lettre remise en préparation. » ; rien sans lettre rendue. */
export function texteLettresRendues(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? "1 lettre remise en préparation." : `${n} lettres remises en préparation.`;
}
