"use server";

import { revalidatePath } from "next/cache";
import { ADMIN_ONLY, isAdmin, requireUser } from "@/lib/auth";
import { siteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import { countAdmins, sendInvitation } from "@/team/members";
import { checkInvite, cleanName, isRole, memberChangeError, NAME_MAX, ROLES, type Role } from "@/team/rules";

export type TeamState = { error?: string; message?: string; values?: { email: string; name: string; role: string } } | null;

/** Invitation d'un membre (administrateurs) : Supabase envoie l'e-mail avec le lien vers /auth/confirm. */
export async function inviteMember(_prev: TeamState, formData: FormData): Promise<TeamState> {
  const { supabase, user } = await requireUser();
  const values = {
    email: String(formData.get("email") ?? ""),
    name: String(formData.get("full_name") ?? ""),
    role: String(formData.get("role") ?? ""),
  };
  if (!(await isAdmin(supabase, user.id))) return { error: ADMIN_ONLY, values };
  const checked = checkInvite(values);
  if ("error" in checked) return { error: checked.error, values };

  const origin = await siteUrl();
  if (!origin) return { error: "Adresse du site inconnue : renseignez APP_URL.", values };
  const result = await sendInvitation(createAdminClient(), { ...checked.values, redirectTo: `${origin}/auth/confirm` });
  if (result.error) return { error: result.error, values };
  revalidatePath("/equipe");
  return { message: `Invitation envoyée à ${checked.values.email}.` };
}

/** Contrôles communs : administrateur, membre existant, règles du dernier administrateur et de son propre compte. */
async function checkChange(memberId: string, next: Role | "retrait") {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(memberId)) return { error: "Membre introuvable." };
  if (!(await isAdmin(supabase, user.id))) return { error: ADMIN_ONLY };
  const admin = createAdminClient();
  const { data: target } = await admin.from("profiles").select("role").eq("id", memberId).maybeSingle();
  if (!target) return { error: "Membre introuvable." };
  let adminCount;
  try {
    adminCount = await countAdmins(admin);
  } catch {
    return { error: "Vérification impossible. Réessayez." };
  }
  const refused = memberChangeError({ actorId: user.id, targetId: memberId, targetRole: target.role, next, adminCount });
  return refused ? { error: refused } : { admin, targetRole: target.role };
}

export async function updateMemberRole(memberId: string, role: string): Promise<TeamState> {
  if (!isRole(role)) return { error: "Rôle inconnu." };
  const checked = await checkChange(memberId, role);
  if ("error" in checked) return { error: checked.error };
  if (checked.targetRole === role) return { message: "Rôle inchangé." };
  const { error } = await checked.admin.from("profiles").update({ role }).eq("id", memberId);
  if (error) return { error: "Le rôle n'a pas pu être changé." };
  revalidatePath("/equipe");
  return { message: `Rôle changé : ${ROLES[role]}.` };
}

/** Retrait d'un membre : son compte est supprimé (profil compris) ; ses notes et brouillons restent, sans auteur. */
export async function removeMember(memberId: string): Promise<TeamState> {
  const checked = await checkChange(memberId, "retrait");
  if ("error" in checked) return { error: checked.error };
  const { error } = await checked.admin.auth.admin.deleteUser(memberId);
  if (error) return { error: "Le compte n'a pas pu être supprimé. Réessayez." };
  revalidatePath("/equipe");
  // Ses lettres restent, sans auteur.
  revalidatePath("/lettres-et-offres");
  return { message: "Membre retiré." };
}

/** Nom affiché : chacun change le sien, les administrateurs celui de tous. */
export async function renameMember(memberId: string, name: string): Promise<TeamState> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(memberId)) return { error: "Membre introuvable." };
  const fullName = cleanName(String(name ?? ""));
  if (!fullName) return { error: `Indiquez un nom (${NAME_MAX} caractères au maximum).` };
  if (memberId !== user.id && !(await isAdmin(supabase, user.id))) return { error: ADMIN_ONLY };
  const { data, error } = await createAdminClient().from("profiles").update({ full_name: fullName }).eq("id", memberId).select("id");
  if (error || !data?.length) return { error: "Membre introuvable." };
  // Le nom apparaît aussi dans le menu, les brouillons attribués et les notes.
  revalidatePath("/", "layout");
  return { message: "Nom enregistré." };
}
