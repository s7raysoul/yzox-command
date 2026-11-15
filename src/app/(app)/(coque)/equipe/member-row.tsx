"use client";

import { Clock, Pencil, UserMinus } from "lucide-react";
import { useState, useTransition } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Dialog } from "@/components/ui/dialog";
import { FormMessage, inputClass, selectClass } from "@/components/ui/field";
import { Meta, MetaItem } from "@/components/ui/meta";
import { NAME_MAX, ROLES, type Role } from "@/team/rules";
import { removeMember, renameMember, updateMemberRole, type TeamState } from "./actions";

export type MemberView = {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  /** État du compte en mots (connexion, invitation) ; null quand la pastille « Invitation en attente » suffit. */
  status: string | null;
  /** Invitation envoyée, pas encore acceptée. */
  pending: boolean;
};

/** Une ligne de l'équipe : rôle et retrait pour les administrateurs, nom modifiable par la personne elle-même. */
export function MemberRow({
  member,
  isSelf,
  canManage,
}: {
  member: MemberView;
  isSelf: boolean;
  /** L'utilisateur connecté est administrateur. */
  canManage: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<TeamState>(null);
  const [role, setRole] = useState<Role>(member.role);
  const [editing, setEditing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const canRename = canManage || isSelf;

  function run(action: () => Promise<TeamState>, onDone?: (r: TeamState) => void) {
    startTransition(async () => {
      const r = await action();
      setResult(r);
      onDone?.(r);
    });
  }

  return (
    <li className="px-5 py-4 lg:px-6">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <Avatar name={member.name} className="mt-0.5" />
          <div className="min-w-0 flex-1">
            {editing ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = String(new FormData(e.currentTarget).get("full_name") ?? "");
                  run(
                    () => renameMember(member.id, name),
                    (r) => {
                      if (!r?.error) setEditing(false);
                    },
                  );
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  name="full_name"
                  defaultValue={member.name}
                  required
                  maxLength={NAME_MAX}
                  aria-label="Nom affiché"
                  autoFocus
                  className={cn(inputClass, "min-w-0 flex-1 basis-56")}
                />
                <Button type="submit" variant="primary" loading={pending}>
                  Enregistrer
                </Button>
                <Button variant="ghost" onClick={() => setEditing(false)}>
                  Annuler
                </Button>
              </form>
            ) : (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="min-w-0 font-medium break-words text-fg">{member.name}</span>
                {isSelf && <Badge tone="accent">Vous</Badge>}
                {!canManage && <Badge>{ROLES[member.role]}</Badge>}
                {member.pending && (
                  <Badge tone="warning" dot>
                    Invitation en attente
                  </Badge>
                )}
              </p>
            )}
            {member.email && (
              <Meta className="mt-1">
                <MetaItem kind="email" title={member.email}>
                  {member.email}
                </MetaItem>
              </Meta>
            )}
            {/* Phrase qui peut passer à la ligne (pas tronquée comme un MetaItem). */}
            {member.status && (
              <p className="mt-0.5 flex gap-1.5 text-small text-muted">
                <Clock className="mt-px size-[15px] shrink-0 text-faint" aria-hidden />
                <span className="min-w-0">{member.status}</span>
              </p>
            )}
          </div>
        </div>

        {(canManage || (canRename && !editing)) && (
          <div className="flex flex-wrap items-center gap-2 pl-11 xl:shrink-0 xl:pl-0">
            {canManage && (
              <div className="w-full sm:w-44">
                <select
                  value={role}
                  disabled={pending}
                  aria-label={`Rôle de ${member.name}`}
                  onChange={(e) => {
                    const next = e.target.value as Role;
                    const previous = role;
                    setRole(next);
                    run(
                      () => updateMemberRole(member.id, next),
                      (r) => {
                        if (r?.error) setRole(previous);
                      },
                    );
                  }}
                  className={selectClass}
                >
                  <option value="membre">{ROLES.membre}</option>
                  <option value="admin">{ROLES.admin}</option>
                </select>
              </div>
            )}
            {canRename && !editing && (
              <Button variant="ghost" icon={<Pencil aria-hidden />} onClick={() => setEditing(true)}>
                Renommer
              </Button>
            )}
            {canManage && !isSelf && (
              <Button variant="ghost" icon={<UserMinus aria-hidden />} disabled={pending} onClick={() => setConfirmRemove(true)}>
                Retirer
              </Button>
            )}
          </div>
        )}
      </div>

      {result?.error && !pending && <FormMessage className="mt-3 sm:ml-11">{result.error}</FormMessage>}
      {result?.message && !pending && (
        <FormMessage tone="success" className="mt-3 sm:ml-11">
          {result.message}
        </FormMessage>
      )}

      {canManage && !isSelf && (
        <Dialog
          open={confirmRemove}
          onClose={() => setConfirmRemove(false)}
          title={`Retirer ${member.name} de l'équipe ?`}
          description="Son compte est supprimé : la personne ne peut plus se connecter. Ses notes et brouillons restent."
        >
          <div className="flex flex-col-reverse gap-2 p-5 sm:flex-row sm:justify-end">
            <Button onClick={() => setConfirmRemove(false)}>Annuler</Button>
            <Button
              variant="danger"
              icon={<UserMinus aria-hidden />}
              loading={pending}
              onClick={() => run(() => removeMember(member.id), () => setConfirmRemove(false))}
            >
              Retirer de l&apos;équipe
            </Button>
          </div>
        </Dialog>
      )}
    </li>
  );
}
