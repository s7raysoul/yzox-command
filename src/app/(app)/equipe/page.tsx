import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadTeam, type TeamMember } from "@/team/members";
import { PageHeader } from "../page-header";
import { InviteForm } from "./invite-form";
import { MemberRow, type MemberView } from "./member-row";

/**
 * État du compte, mis en forme ici (fuseau suisse) plutôt que dans le navigateur. Les dates de connexion ne sont
 * montrées qu'aux administrateurs (et à chacun pour son propre compte) : données d'activité, minimisées (LPD).
 */
function memberStatus(m: TeamMember, withDates: boolean) {
  if (m.lastSignInAt) return withDates ? `Dernière connexion le ${formatDateTime(m.lastSignInAt)}` : "Actif";
  if (m.invitedAt) return withDates ? `Invitation envoyée le ${formatDate(m.invitedAt)}, pas encore acceptée` : "Invitation en attente";
  return "Jamais connecté";
}

export default async function TeamPage() {
  const { supabase, user } = await requireUser();
  // E-mails et connexions lus par l'API d'administration, côté serveur seulement.
  const members = await loadTeam(supabase, createAdminClient());
  const canManage = members.find((m) => m.id === user.id)?.role === "admin";
  const admins = members.filter((m) => m.role === "admin").length;
  const views: MemberView[] = members.map((m) => ({
    id: m.id,
    name: m.name,
    email: m.email,
    role: m.role,
    status: memberStatus(m, canManage || m.id === user.id),
  }));

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Comptes" title="Équipe" description="Les personnes qui ont accès à Yzox Command.">
        <Link
          href="/mot-de-passe"
          className="rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2"
        >
          Changer mon mot de passe
        </Link>
      </PageHeader>

      <section className="rounded-2xl border border-line bg-surface">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="font-semibold">Membres</h2>
          <span className="text-sm text-muted">
            {members.length} compte{members.length > 1 ? "s" : ""} · {admins} administrateur{admins > 1 ? "s" : ""}
          </span>
        </div>
        <ul className="divide-y divide-line">
          {views.map((m) => (
            <MemberRow key={m.id} member={m} isSelf={m.id === user.id} canManage={canManage} />
          ))}
        </ul>
      </section>

      {canManage ? (
        <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
          <div>
            <h2 className="font-semibold">Inviter un membre</h2>
            <p className="mt-1 text-sm text-muted">
              La personne invitée reçoit un e-mail d&apos;invitation (envoyé par Supabase) pour choisir son mot de passe. Lien expiré ? Invitez à
              nouveau la même adresse.
            </p>
          </div>
          <InviteForm />
        </section>
      ) : (
        <p className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-muted">
          Seuls les administrateurs invitent de nouveaux membres, changent les rôles et retirent des comptes.
        </p>
      )}

      <p className="text-sm text-muted">
        Administrateur : gère l&apos;équipe, les réglages du récapitulatif et le lien de l&apos;agenda. Membre : tout le reste (projets, brouillons,
        envois, suivi). Un administrateur ne peut pas retirer son propre compte, et l&apos;équipe garde toujours au moins un administrateur.
      </p>
    </div>
  );
}
