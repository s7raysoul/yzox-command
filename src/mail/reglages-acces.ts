import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { UUID_RE } from "@/lib/validation";

/**
 * Boîte d'envoi des e-mails réservée aux administrateurs : décision du patron (17.11.2026). Enregistrer, changer et retirer
 * la boîte exigent un administrateur ; un membre ne voit que l'adresse d'expédition (EnvoiPanel).
 */
export const REGLAGES_ENVOI_ADMINISTRATEURS_SEULEMENT = true;

export const ENTREPRISE_INTROUVABLE = "Entreprise introuvable.";
export const REGLAGES_ADMIN_SEULEMENT = "Seul un administrateur peut régler la boîte d'envoi.";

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

export const RETAPER_MOT_DE_PASSE = "Vous changez le serveur d'envoi : retapez le mot de passe de la boîte.";

type Connexion = { smtp_host: string; smtp_port: number; smtp_user: string };

/**
 * Le mot de passe déjà enregistré peut-il resservir ? Seulement avec exactement la même connexion : même serveur, même port
 * (donc même chiffrement : SSL sur le port 465, STARTTLS exigé ailleurs) et même identifiant. Sinon il faut le retaper : la
 * vérification de la connexion l'enverrait, déchiffré, au nouveau serveur (un membre pourrait le récupérer en y mettant le sien).
 */
export function memeConnexion(avant: Connexion, apres: Connexion): boolean {
  return (
    avant.smtp_host.trim().toLowerCase() === apres.smtp_host.trim().toLowerCase() &&
    Number(avant.smtp_port) === Number(apres.smtp_port) &&
    avant.smtp_user.trim() === apres.smtp_user.trim()
  );
}
