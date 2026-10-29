// Règles de l'équipe sans accès aux données : rôles, contrôles des formulaires et messages d'erreur.
// Module simple, importable par les pages, les actions et les composants navigateur.
import { isEmail } from "@/lib/validation";

export const ROLES = { admin: "Administrateur", membre: "Membre" } as const;
export type Role = keyof typeof ROLES;

export const NAME_MAX = 100;
export const PASSWORD_MIN = 10;
// Limite de Supabase Auth (bcrypt).
export const PASSWORD_MAX = 72;

export function isRole(value: unknown): value is Role {
  return value === "admin" || value === "membre";
}

/** Nom affiché : espaces superflus retirés ; null s'il est vide ou trop long. */
export function cleanName(value: string) {
  const name = value.replace(/\s+/g, " ").trim();
  return name && name.length <= NAME_MAX ? name : null;
}

/** Nom d'un membre, sinon le début de son e-mail. */
export function displayName(fullName: string | null | undefined, email?: string | null) {
  return fullName?.trim() || email?.split("@")[0] || "Membre";
}

/** Contrôle du formulaire d'invitation. */
export function checkInvite(input: { email: string; name: string; role: string }):
  | { error: string }
  | { values: { email: string; fullName: string; role: Role } } {
  const email = input.email.trim().toLowerCase();
  if (!isEmail(email)) return { error: "L'adresse e-mail n'est pas valide." };
  const fullName = cleanName(input.name);
  if (!fullName) return { error: `Indiquez le nom de la personne (${NAME_MAX} caractères au maximum).` };
  if (!isRole(input.role)) return { error: "Rôle inconnu." };
  return { values: { email, fullName, role: input.role } };
}

/** Changement de rôle ou retrait : jamais son propre compte, jamais le dernier administrateur. Null si autorisé. */
export function memberChangeError(change: {
  actorId: string;
  targetId: string;
  targetRole: string;
  next: Role | "retrait";
  adminCount: number;
}) {
  if (change.next === "retrait" && change.actorId === change.targetId) return "Vous ne pouvez pas retirer votre propre compte.";
  if (change.targetRole === "admin" && change.next !== "admin" && change.adminCount <= 1) {
    return "Il faut garder au moins un administrateur.";
  }
  return null;
}

/** Nouveau mot de passe : longueur et confirmation. Null s'il convient. */
export function passwordError(password: string, confirmation: string) {
  if (password.length < PASSWORD_MIN) return `Le mot de passe doit faire au moins ${PASSWORD_MIN} caractères.`;
  if (password.length > PASSWORD_MAX) return `Le mot de passe doit faire au plus ${PASSWORD_MAX} caractères.`;
  if (password !== confirmation) return "Les deux mots de passe ne correspondent pas.";
  return null;
}

type AuthFailure = { code?: string; status?: number; message: string };

export function inviteErrorMessage(error: AuthFailure) {
  if (error.code === "email_exists" || error.code === "user_already_exists" || /already been registered/i.test(error.message)) {
    return "Cette adresse a déjà un compte.";
  }
  if (error.code === "over_email_send_rate_limit" || error.code === "over_request_rate_limit" || error.status === 429) {
    return "Trop d'e-mails envoyés par Supabase : réessayez dans une heure.";
  }
  if (error.code === "email_address_not_authorized") {
    return "Supabase refuse cette adresse : sans serveur SMTP configuré dans Supabase, il n'écrit qu'aux membres de l'organisation Supabase.";
  }
  return "L'invitation n'a pas pu être envoyée. Réessayez.";
}

export function passwordUpdateMessage(error: AuthFailure) {
  if (error.code === "same_password") return "Choisissez un mot de passe différent de l'actuel.";
  if (error.code === "weak_password") return "Mot de passe trop faible : allongez-le ou mélangez lettres et chiffres.";
  if (error.code === "reauthentication_needed") return "Reconnectez-vous, puis changez votre mot de passe.";
  return "Le mot de passe n'a pas pu être enregistré. Réessayez.";
}
