import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { formatDate } from "@/lib/format";

// Interrupteur de la collecte du matin (Réglages) : la seule lecture et la seule écriture du réglage, avec le client admin
// (app_settings n'est lue et écrite qu'avec la clé de service).
//
// Arrêtée : la collecte planifiée du matin, le tri par l'IA qui la suit et le carnet des architectes ne partent pas. Les
// rappels de délais (relances, échéances du récapitulatif) continuent, et « Lancer la collecte » reste possible.

type Admin = SupabaseClient<Database>;

export type CollecteDuMatin = {
  active: boolean;
  /** Date du dernier changement ; null s'il n'a jamais changé. */
  changeeLe: string | null;
  /** Compte qui l'a changé ; null s'il n'a jamais changé ou si le compte a été supprimé. */
  changeePar: string | null;
  /** false : le réglage n'a pas pu être lu, la collecte part quand même (active vaut alors true). */
  lu: boolean;
};

const PAR_DEFAUT: CollecteDuMatin = { active: true, changeeLe: null, changeePar: null, lu: true };

/** Trace des tâches du matin qui ne partent pas (résultat de la tâche, dans le journal des tâches). */
export const COLLECTE_ARRETEE = "Collecte du matin arrêtée dans les Réglages : rien n'a été cherché.";

/** Trace d'une tâche partie faute de pouvoir lire le réglage (résultat de la tâche). */
export const REGLAGE_ILLISIBLE = "Réglage de la collecte du matin illisible : la tâche est partie quand même.";

/** Refus d'un changement demandé par un membre qui n'est pas administrateur (le même texte qu'à l'écran). */
export const REGLAGE_RESERVE = "Seul un administrateur peut changer ce réglage.";

/** Ce qu'une tâche sait d'elle-même : son type et ce qu'on lui a donné (payload). */
export type TacheLue = { type: string; payload: unknown };

function champs(payload: unknown): Record<string, unknown> {
  return payload && typeof payload === "object" && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {};
}

/**
 * La tâche obéit-elle à l'interrupteur ? Seulement la collecte (« daily ») et le carnet des architectes lancés par une
 * fonction planifiée du matin (payload.matin) ; jamais un bouton (« Lancer la collecte », « Chercher l'e-mail » d'un bureau).
 */
export function obeitALInterrupteur(tache: TacheLue) {
  const p = champs(tache.payload);
  if (p.matin !== true) return false;
  return tache.type === "daily" || (tache.type === "architects" && !p.architectId);
}

export type DecisionDuMatin = { part: true; reglage?: string } | { part: false; skipped: string };

/**
 * Que fait cette tâche ? `reglage` : celui lu pour elle (null quand elle n'obéit pas à l'interrupteur). Arrêtée : elle ne
 * part pas et le dit (skipped). Réglage illisible : elle part, et le dit (reglage).
 */
export function decisionDuMatin(tache: TacheLue, reglage: CollecteDuMatin | null): DecisionDuMatin {
  if (!obeitALInterrupteur(tache) || !reglage) return { part: true };
  if (!reglage.lu) return { part: true, reglage: REGLAGE_ILLISIBLE };
  return reglage.active ? { part: true } : { part: false, skipped: COLLECTE_ARRETEE };
}

/**
 * Le récapitulatif dit ce qui s'est passé à 5 h, pas la position de l'interrupteur à 6 h 45. `tache` : la dernière tâche
 * « daily » du matin lancée depuis le récapitulatif précédent ; arrêtée si son résultat dit qu'elle n'a pas collecté
 * (skipped). Sans tâche (fonction planifiée pas partie), la position actuelle de l'interrupteur décide.
 */
export function collecteArreteePourLeRecap(tache: { result: unknown } | null, reglage: Pick<CollecteDuMatin, "active">) {
  if (tache) return typeof champs(tache.result).skipped === "string";
  return !reglage.active;
}

/**
 * État de la collecte du matin pour le récapitulatif préparé maintenant (depuis `since`), et la trace à écrire dans son
 * résultat si quelque chose n'a pas pu être lu. Dans le doute, « collectée » : le récapitulatif reste celui d'avant.
 */
export async function collecteDuMatinPourLeRecap(admin: Admin, since: Date): Promise<{ arretee: boolean; trace: string | null }> {
  let tache: { result: unknown } | null = null;
  let trace: string | null = null;
  try {
    const { data, error } = await admin
      .from("jobs")
      .select("result")
      .eq("type", "daily")
      .eq("payload->>matin", "true")
      .gte("created_at", since.toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    tache = data;
  } catch (e) {
    console.error("Récapitulatif : tâche du matin illisible :", (e as Error).message);
    trace = "Tâche de la collecte du matin illisible : le réglage actuel a décidé.";
  }
  if (tache) return { arretee: collecteArreteePourLeRecap(tache, PAR_DEFAUT), trace };
  const reglage = await lireCollecteDuMatin(admin);
  return { arretee: collecteArreteePourLeRecap(null, reglage), trace: trace ?? (reglage.lu ? null : REGLAGE_ILLISIBLE) };
}

/**
 * Réglage actuel. Ligne unique absente : activée (comme la valeur par défaut de la colonne). Lecture impossible : dans le
 * doute, la collecte part, et l'erreur est écrite dans le journal du serveur — un réglage illisible n'arrête jamais en silence
 * la collecte du matin.
 */
export async function lireCollecteDuMatin(admin: Admin): Promise<CollecteDuMatin> {
  try {
    const { data, error } = await admin
      .from("app_settings")
      .select("daily_collect_enabled, daily_collect_changed_at, daily_collect_changed_by")
      .eq("id", true)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return PAR_DEFAUT;
    return {
      // Seul un « non » explicite arrête la collecte.
      active: data.daily_collect_enabled !== false,
      changeeLe: data.daily_collect_changed_at,
      changeePar: data.daily_collect_changed_by,
      lu: true,
    };
  } catch (e) {
    console.error("Collecte du matin : réglage illisible, la collecte part quand même :", (e as Error).message);
    return { ...PAR_DEFAUT, lu: false };
  }
}

export const REGLAGE_IMPOSSIBLE = "Le réglage n'a pas été enregistré : réessayez dans un instant.";

/**
 * Allume ou arrête la collecte du matin, au nom de `auteur` (l'utilisateur connecté, vérifié par l'appelant), s'il est
 * administrateur (comme les autres réglages de l'équipe). Rend le nouvel état, ou un message clair en cas de refus ou d'échec.
 */
export async function reglerCollecteDuMatin(
  admin: Admin,
  { active, auteur, administrateur }: { active: unknown; auteur: string; administrateur: boolean },
): Promise<{ etat: CollecteDuMatin } | { error: string }> {
  if (!administrateur) return { error: REGLAGE_RESERVE };
  if (typeof active !== "boolean") return { error: "Position inconnue : rechargez la page." };
  try {
    const { data, error } = await admin.rpc("regler_collecte_du_matin", { p_active: active, p_auteur: auteur });
    if (error) throw new Error(error.message);
    const rendu = (data ?? {}) as { active?: unknown; changed_at?: unknown; changed_by?: unknown };
    return {
      etat: {
        active: typeof rendu.active === "boolean" ? rendu.active : active,
        changeeLe: typeof rendu.changed_at === "string" ? rendu.changed_at : null,
        changeePar: typeof rendu.changed_by === "string" ? rendu.changed_by : null,
        lu: true,
      },
    };
  } catch (e) {
    console.error("Collecte du matin : réglage non enregistré :", (e as Error).message);
    return { error: REGLAGE_IMPOSSIBLE };
  }
}

/** « Arrêtée le 15.11.2026 par Marc Sousa. » (sans auteur connu : la date seule). */
export function texteArretee(reglage: Pick<CollecteDuMatin, "active" | "changeeLe">, auteur: string | null) {
  if (reglage.active) return null;
  const le = formatDate(reglage.changeeLe);
  if (!le) return "Arrêtée.";
  return auteur ? `Arrêtée le ${le} par ${auteur}.` : `Arrêtée le ${le}.`;
}
