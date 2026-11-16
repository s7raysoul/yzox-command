import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { UUID_RE } from "@/lib/validation";

/**
 * Réglages d'envoi des e-mails réservés aux administrateurs (comme « Ce que voient vos clients ») : décision du patron, pas
 * encore prise. Éteint, tout membre de l'équipe les règle, comme avant.
 */
export const REGLAGES_ENVOI_ADMINISTRATEURS_SEULEMENT = false;

export const ENTREPRISE_INTROUVABLE = "Entreprise introuvable.";
export const REGLAGES_ADMIN_SEULEMENT = "Réservé aux administrateurs.";

type Session = Pick<SupabaseClient<Database>, "from">;

/**
 * Peut-on toucher aux réglages d'envoi de cette entreprise ? À appeler avant toute écriture par la clé de service, qui passe
 * outre les règles d'accès de la base. L'identifiant doit être bien formé, puis l'entreprise est relue avec le client de la
 * session : c'est la règle d'accès de la base qui décide (un compte hors de l'équipe ne la voit pas).
 */
export async function accesReglagesEnvoi(
  supabase: Session,
  userId: string,
  companyId: unknown,
  adminSeulement: boolean = REGLAGES_ENVOI_ADMINISTRATEURS_SEULEMENT,
): Promise<{ ok: true; companyId: string } | { ok: false; error: string }> {
  if (typeof companyId !== "string" || !UUID_RE.test(companyId)) return { ok: false, error: ENTREPRISE_INTROUVABLE };
  const { data, error } = await supabase.from("companies").select("id").eq("id", companyId).maybeSingle();
  if (error) return { ok: false, error: "Lecture impossible : réessayez." };
  if (!data) return { ok: false, error: ENTREPRISE_INTROUVABLE };
  if (adminSeulement) {
    const { data: profil } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
    if (profil?.role !== "admin") return { ok: false, error: REGLAGES_ADMIN_SEULEMENT };
  }
  return { ok: true, companyId };
}
