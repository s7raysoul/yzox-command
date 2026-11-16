import { Lock, ShieldCheck, User } from "lucide-react";
import type { Metadata } from "next";
import { Carte } from "@/kit/carte";
import { Repli } from "@/kit/repli";
import { requireUser } from "@/lib/auth";
import { relativeDateTime, todayZurich } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadTeam, type TeamMember } from "@/team/members";
import { ROLES } from "@/team/rules";
import { NOM_APPLICATION } from "@/brand/marque";
import { compte } from "@/app/(app)/_outils/textes";
import { InviteForm } from "./invite-form";
import { MemberRow, type MemberView } from "./member-row";

export const metadata: Metadata = { title: "Équipe" };

/**
 * État du compte, mis en forme ici (fuseau suisse) plutôt que dans le navigateur. Les dates de connexion ne sont montrées
 * qu'aux administrateurs (et à chacun pour son propre compte) : données d'activité, minimisées (LPD).
 */
function memberStatus(m: TeamMember, withDates: boolean, today: string): Pick<MemberView, "status" | "pending"> {
  if (m.lastSignInAt) return { pending: false, status: withDates ? `Dernière connexion ${relativeDateTime(m.lastSignInAt, today)}` : "Compte actif" };
  if (m.invitedAt) return { pending: true, status: withDates ? `Invitation envoyée ${relativeDateTime(m.invitedAt, today)}` : null };
  return { pending: false, status: "Jamais connecté" };
}

/**
 * Équipe (lot 7b) : qui a accès à l'application, et inviter quelqu'un. Une ligne par personne, qui s'ouvre sur ce qu'on peut y
 * changer ; « Inviter une personne » pour un administrateur, une phrase pour un membre. Le nombre de personnes et
 * d'administrateurs vient de la même lecture que la liste (loadTeam).
 */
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
    <div className="space-y-3.5 lg:max-w-[760px] lg:space-y-5">
      <div className="px-1 pt-1 lg:pt-0">
        <h1 className="text-titre">Équipe</h1>
        <p className="mt-1.5 text-second text-encre-2">
          {`${compte(members.length, "personne a", "personnes ont")} accès à ${NOM_APPLICATION}, dont ${compte(admins, "administrateur", "administrateurs")}.`}
        </p>
      </div>

      {canManage ? (
        <InviteForm />
      ) : (
        <p className="flex items-start gap-2 px-1 text-second font-semibold text-encre-2">
          <Lock aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
          Seul un administrateur invite une personne, change un rôle ou retire un compte.
        </p>
      )}

      <Carte titre="Les personnes" compteur={members.length}>
        {views.map((m) => (
          <MemberRow key={m.id} member={m} isSelf={m.id === user.id} canManage={canManage} />
        ))}
      </Carte>

      <Repli titre="Qui peut faire quoi">
        <ul className="space-y-3 px-[18px] pb-2">
          <li className="flex items-start gap-3">
            <ShieldCheck aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-action-texte" />
            <span className="min-w-0 text-courant">
              <span className="block font-semibold">{ROLES.admin}</span>
              <span className="block text-second text-encre-2">Gère l&apos;équipe, la collecte du matin, le récapitulatif et le lien de l&apos;agenda.</span>
            </span>
          </li>
          <li className="flex items-start gap-3">
            <User aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
            <span className="min-w-0 text-courant">
              <span className="block font-semibold">{ROLES.membre}</span>
              <span className="block text-second text-encre-2">Tout le reste : chantiers, lettres, offres, envois et suivi.</span>
            </span>
          </li>
        </ul>
        <p className="px-[18px] pt-1 pb-2 text-second text-encre-2">Un administrateur ne retire pas son propre compte, et l&apos;équipe garde toujours au moins un administrateur.</p>
      </Repli>
    </div>
  );
}
