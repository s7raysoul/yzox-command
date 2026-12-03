import type { SupabaseClient } from "@supabase/supabase-js";
import { sleep, swissDateToIso } from "@/collectors/http";
import { PAUSE_AVANT_SECOURS_MS, lireLaCoucheVd } from "@/collectors/vd-wms";
import type { Database } from "@/lib/database.types";

type Admin = SupabaseClient<Database>;

export type DecisionAttributes = {
  NO_CAMAC: number;
  DECISION_COMMUNALE: string | null;
  DATE_DECISION: string | null; // "17.04.2025"
  ETAT: string | null;
};

// Valeurs relevées dans la couche le 29.10.2026 : toute autre valeur est signalée dans le résultat de la tâche.
const KNOWN_DECISIONS = ["Accordé", "Refusé", "Abandonné"];
const KNOWN_STATES = ["Enquête publique en cours", "Procédure en cours", "Permis délivré", "Réalisé", "Abandonné/refusé"];
// États qui valent décision quand la décision communale n'est pas renseignée.
const FINAL_STATES = ["Permis délivré", "Réalisé", "Abandonné/refusé"];
/** Permis accordé : décision communale, permis délivré ou construction réalisée. */
export const GRANTED_DECISIONS: readonly string[] = ["Accordé", "Permis délivré", "Réalisé"];

/** Une décision est relue au plus une fois par jour tant qu'elle n'est pas tombée. */
const RECHECK_MS = 20 * 3_600_000;
const CHUNK = 100;

function isoDay(value: string | null) {
  const iso = value ? swissDateToIso(value) : null;
  return iso && !Number.isNaN(Date.parse(iso)) && new Date(iso).toISOString().startsWith(iso) ? iso : null;
}

/** Décision communale d'un dossier CAMAC (null tant que la procédure est en cours). */
export function decisionFromAttributes(a: Pick<DecisionAttributes, "DECISION_COMMUNALE" | "DATE_DECISION" | "ETAT">) {
  const communal = a.DECISION_COMMUNALE?.trim() || null;
  const state = a.ETAT?.trim() || null;
  let decision = communal ?? (state && FINAL_STATES.includes(state) ? state : null);
  // Dossier abandonné ou refusé après coup (plus de 400 permis « Accordé » dans ce cas) : pas de relance.
  if (state === "Abandonné/refusé" && decision === "Accordé") decision = state;
  return { decision, decision_on: isoDay(a.DATE_DECISION) };
}

export function isPermitGranted(decision: string | null | undefined) {
  return !!decision && GRANTED_DECISIONS.includes(decision);
}

/** N° CAMAC utilisables dans la requête : uniquement des chiffres (aucune injection possible dans le filtre). */
export function camacNumbers(refs: string[]) {
  return refs.filter((ref) => /^\d+$/.test(ref));
}

/**
 * Projets vaudois dont la décision est attendue : ceux qui ont reçu au moins un envoi, et ceux reportés au tri « quand le
 * permis sera délivré » (ils reviennent dans la file du Tri dès que la décision tombe).
 */
async function watchedVaudProjectIds(admin: Admin) {
  const ids = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("offer_drafts")
      .select("project_id, projects!inner(source)")
      .eq("status", "envoye")
      .eq("projects.source", "vd_camac")
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) ids.add(row.project_id);
    if (!data || data.length < 1000) break;
  }
  for (let from = 0; ; from += 1000) {
    // Reporté au permis pour une entreprise au moins (sa décision, ou celle de tout le chantier) : une entreprise peut
    // attendre le permis pendant qu'une autre n'a rien décidé (le résumé de project_triage ne le dit pas).
    const { data, error } = await admin
      .from("project_company_triage")
      .select("project_id, projects!inner(source)")
      .eq("decision", "plus_tard")
      .eq("snooze_until_permit", true)
      .eq("projects.source", "vd_camac")
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const row of data ?? []) ids.add(row.project_id);
    if (!data || data.length < 1000) break;
  }
  return [...ids];
}

/**
 * Relit dans la couche CAMAC la décision des projets vaudois suivis (envoi ou report au permis) dont la décision n'est pas
 * encore connue. Écrit sur les projets : passe obligatoirement par la clé de service (projets en lecture seule pour l'équipe).
 * `lireCouche` : lireLaCoucheVd (adresse habituelle, ou le service de carte en secours), remplacée par les tests.
 */
export async function refreshVaudDecisions(admin: Admin, deadline: number, lireCouche: typeof lireLaCoucheVd = lireLaCoucheVd) {
  const cutoff = Date.now() - RECHECK_MS;
  const projectIds = await watchedVaudProjectIds(admin);
  const todo: { id: string; source_ref: string }[] = [];
  for (let i = 0; i < projectIds.length; i += 200) {
    const { data, error } = await admin
      .from("projects")
      .select("id, source_ref, decision_checked_at")
      .in("id", projectIds.slice(i, i + 200))
      .is("decision", null);
    if (error) throw new Error(error.message);
    for (const p of data ?? []) {
      if (!p.decision_checked_at || Date.parse(p.decision_checked_at) < cutoff) todo.push(p);
    }
  }
  const valid = new Set(camacNumbers(todo.map((p) => p.source_ref)));
  const projects = todo.filter((p) => valid.has(p.source_ref));

  let checked = 0;
  let granted = 0;
  const unknown = new Set<string>();
  let error: string | undefined;
  // Adresse habituelle de la couche d'abord ; en panne, le service de carte (src/collectors/vd-wms.ts), et les tranches
  // suivantes y vont tout droit.
  let restEnPanne = false;
  let secours = false;
  for (let i = 0; i < projects.length && Date.now() < deadline; i += CHUNK) {
    const chunk = projects.slice(i, i + CHUNK);
    let features: { attributes: DecisionAttributes }[];
    try {
      const lue = await lireCouche(`NO_CAMAC IN (${chunk.map((p) => p.source_ref).join(",")})`, ["NO_CAMAC", "DECISION_COMMUNALE", "DATE_DECISION", "ETAT"], {
        // Un objet par n° CAMAC : le double de la tranche laisse de la marge sans jamais couper la réponse.
        max: 2 * CHUNK + 1,
        // Le suivi ne lit pas la position : un ancien dossier sans point ne bloque pas sa tranche.
        point: false,
        rest: { returnGeometry: "false" },
        essayerRest: !restEnPanne,
      });
      features = lue.features;
      if (lue.chemin === "wms") restEnPanne = secours = true;
    } catch (e) {
      // Service indisponible (adresse habituelle et service de carte) : on réessaiera au prochain passage.
      error = `Couche CAMAC : ${(e as Error).message}`;
      break;
    }
    const byNumber = new Map(features.map((f) => [String(f.attributes.NO_CAMAC), f.attributes]));
    const now = new Date().toISOString();
    const pending: string[] = [];
    for (const p of chunk) {
      const a = byNumber.get(p.source_ref);
      if (a?.DECISION_COMMUNALE && !KNOWN_DECISIONS.includes(a.DECISION_COMMUNALE)) unknown.add(a.DECISION_COMMUNALE);
      if (a?.ETAT && !KNOWN_STATES.includes(a.ETAT)) unknown.add(a.ETAT);
      const { decision, decision_on } = a ? decisionFromAttributes(a) : { decision: null, decision_on: null };
      if (!decision) {
        pending.push(p.id);
        continue;
      }
      const { error: updateError } = await admin
        .from("projects")
        .update({ decision, decision_on, decision_checked_at: now })
        .eq("id", p.id);
      if (updateError) throw new Error(updateError.message);
      if (isPermitGranted(decision)) granted++;
    }
    // Toujours en cours (ou absent de la couche) : on note seulement la date de lecture.
    if (pending.length > 0) {
      const { error: updateError } = await admin.from("projects").update({ decision_checked_at: now }).in("id", pending);
      if (updateError) throw new Error(updateError.message);
    }
    checked += chunk.length;
    await sleep(secours ? PAUSE_AVANT_SECOURS_MS : 300);
  }
  return { checked, granted, unknown: [...unknown], error, ...(secours ? { secours: "lu par le service de carte de l'État de Vaud (adresse habituelle en panne)" } : {}) };
}
