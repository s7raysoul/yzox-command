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

/** Trace des tâches du matin qui ne partent pas (résultat de la tâche, dans le journal des tâches). */
export const COLLECTE_ARRETEE = "Collecte du matin arrêtée dans les Réglages : rien n'a été cherché.";

const PAR_DEFAUT: CollecteDuMatin = { active: true, changeeLe: null, changeePar: null, lu: true };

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
 * Allume ou arrête la collecte du matin, au nom de `auteur` (l'utilisateur connecté, vérifié par l'appelant). Rend le
 * nouvel état, ou un message clair en cas d'échec.
 */
export async function reglerCollecteDuMatin(
  admin: Admin,
  { active, auteur }: { active: unknown; auteur: string },
): Promise<{ etat: CollecteDuMatin } | { error: string }> {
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
