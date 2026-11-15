import { KeyRound, ShieldCheck, User, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { Panel, listClass } from "@/components/ui/panel";
import { formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import { relativeDateTime, todayZurich } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadTeam, type TeamMember } from "@/team/members";
import { ROLES } from "@/team/rules";
import { PageHeader } from "../page-header";
import { InviteForm } from "./invite-form";
import { MemberRow, type MemberView } from "./member-row";
import { NOM_APPLICATION } from "@/brand/marque";

export const metadata: Metadata = { title: "Équipe" };

/**
 * État du compte, mis en forme ici (fuseau suisse) plutôt que dans le navigateur. Les dates de connexion ne sont
 * montrées qu'aux administrateurs (et à chacun pour son propre compte) : données d'activité, minimisées (LPD).
 * Invitation non acceptée : signalée par une pastille dans la ligne ; le texte ne donne alors que la date d'envoi.
 */
function memberStatus(m: TeamMember, withDates: boolean, today: string): Pick<MemberView, "status" | "pending"> {
  if (m.lastSignInAt) return { pending: false, status: withDates ? `Dernière connexion ${relativeDateTime(m.lastSignInAt, today)}` : "Compte actif" };
  if (m.invitedAt) return { pending: true, status: withDates ? `Invitation envoyée ${relativeDateTime(m.invitedAt, today)}` : null };
  return { pending: false, status: "Jamais connecté" };
}

function plural(count: number, one: string, many: string) {
  return `${formatCount(count)} ${count > 1 ? many : one}`;
}

export default async function TeamPage() {
  const { supabase, user } = await requireUser();
  // E-mails et connexions lus par l'API d'administration, côté serveur seulement.
  const members = await loadTeam(supabase, createAdminClient());
  const canManage = members.find((m) => m.id === user.id)?.role === "admin";
  const admins = members.filter((m) => m.role === "admin").length;
  const today = todayZurich();
  const views: MemberView[] = members.map((m) => ({
    id: m.id,
    name: m.name,
    email: m.email,
    role: m.role,
    ...memberStatus(m, canManage || m.id === user.id, today),
  }));

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        title="Équipe"
        description={`Les personnes qui ont accès à ${NOM_APPLICATION}, et ce que chacune peut faire.`}
        actions={
          <>
            <ButtonLink href="/mot-de-passe" icon={<KeyRound aria-hidden />}>
              Changer mon mot de passe
            </ButtonLink>
            {canManage && (
              <ButtonLink href="#inviter" variant="primary" icon={<UserPlus aria-hidden />}>
                Inviter un membre
              </ButtonLink>
            )}
          </>
        }
      />

      <Panel
        title="Membres"
        description={`${plural(members.length, "compte", "comptes")}, dont ${plural(admins, "administrateur", "administrateurs")}.`}
        flush
      >
        <ul className={listClass}>
          {views.map((m) => (
            <MemberRow key={m.id} member={m} isSelf={m.id === user.id} canManage={canManage} />
          ))}
        </ul>
      </Panel>

      <div className="grid items-start gap-6 xl:grid-cols-12 xl:gap-8">
        {canManage && (
          <Panel
            id="inviter"
            title="Inviter un membre"
            description="La personne reçoit un e-mail avec un lien pour choisir son mot de passe."
            className="xl:col-span-7"
          >
            <InviteForm />
          </Panel>
        )}

        <Panel
          title="Rôles"
          description={
            canManage
              ? "Ce que chaque rôle permet de faire."
              : "Seuls les administrateurs invitent de nouveaux membres, changent les rôles et retirent des comptes."
          }
          className={canManage ? "xl:col-span-5" : "xl:col-span-8"}
        >
          <ul className="space-y-4">
            <li className="flex gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent">
                <ShieldCheck aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block font-medium text-fg">{ROLES.admin}</span>
                <span className="block text-small text-muted">Gère l&apos;équipe, les réglages du récapitulatif et le lien de l&apos;agenda.</span>
              </span>
            </li>
            <li className="flex gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-fg-2">
                <User aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block font-medium text-fg">{ROLES.membre}</span>
                <span className="block text-small text-muted">Tout le reste : projets, brouillons, envois et suivi.</span>
              </span>
            </li>
          </ul>
          <p className="mt-5 border-t border-line pt-4 text-small text-muted">
            Un administrateur ne peut pas retirer son propre compte, et l&apos;équipe garde toujours au moins un administrateur.
          </p>
        </Panel>
      </div>
    </div>
  );
}
