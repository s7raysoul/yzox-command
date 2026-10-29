import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { displayName, inviteErrorMessage, isRole, type Role } from "./rules";

type Client = SupabaseClient<Database>;

/**
 * Invitation par Supabase Auth : e-mail avec un lien vers /auth/confirm. Le profil est créé par le déclencheur de la base,
 * puis on y inscrit le nom et le rôle choisis. Une adresse invitée mais pas encore confirmée reçoit un nouveau lien.
 */
export async function sendInvitation(
  admin: Client,
  input: { email: string; fullName: string; role: Role; redirectTo: string },
): Promise<{ error?: string; userId?: string }> {
  const { data, error } = await admin.auth.admin.inviteUserByEmail(input.email, {
    redirectTo: input.redirectTo,
    data: { full_name: input.fullName },
  });
  if (error || !data.user) return { error: inviteErrorMessage(error ?? { message: "" }) };
  const { error: profileError } = await admin
    .from("profiles")
    .upsert({ id: data.user.id, full_name: input.fullName, role: input.role }, { onConflict: "id" });
  if (profileError) return { error: "Invitation envoyée, mais le rôle n'a pas pu être enregistré : corrigez-le dans la liste." };
  return { userId: data.user.id };
}

export async function countAdmins(admin: Client) {
  const { count, error } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("role", "admin");
  if (error) throw new Error("Lecture des administrateurs impossible.");
  return count ?? 0;
}

export type TeamMember = {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  lastSignInAt: string | null;
  invitedAt: string | null;
};

/** Membres de l'équipe : profils (client de l'utilisateur) et e-mails des comptes (API d'administration, côté serveur uniquement). */
export async function loadTeam(supabase: Client, admin: Client): Promise<TeamMember[]> {
  const [{ data: profiles, error }, { data: auth }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, role"),
    admin.auth.admin.listUsers({ perPage: 200 }),
  ]);
  if (error) throw new Error("Lecture de l'équipe impossible.");
  const users = new Map<string, User>((auth?.users ?? []).map((u) => [u.id, u]));
  return (profiles ?? [])
    .map((p) => {
      const user = users.get(p.id);
      return {
        id: p.id,
        name: displayName(p.full_name, user?.email),
        email: user?.email ?? null,
        role: isRole(p.role) ? p.role : "membre",
        lastSignInAt: user?.last_sign_in_at ?? null,
        invitedAt: user?.invited_at ?? null,
      } satisfies TeamMember;
    })
    .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name, "fr") : a.role === "admin" ? -1 : 1));
}

/** Membres proposés dans les listes d'attribution : identifiant et nom, par ordre alphabétique. */
export async function memberOptions(supabase: Client) {
  const { data } = await supabase.from("profiles").select("id, full_name");
  return (data ?? [])
    .map((p) => ({ id: p.id, name: displayName(p.full_name) }))
    .sort((a, b) => a.name.localeCompare(b.name, "fr"));
}
