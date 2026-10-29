"use client";

import { useState, useTransition } from "react";
import { NAME_MAX, ROLES, type Role } from "@/team/rules";
import { removeMember, renameMember, updateMemberRole, type TeamState } from "./actions";

export type MemberView = { id: string; name: string; email: string | null; role: Role; status: string };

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
  const canRename = canManage || isSelf;

  function run(action: () => Promise<TeamState>, onDone?: (r: TeamState) => void) {
    startTransition(async () => {
      const r = await action();
      setResult(r);
      onDone?.(r);
    });
  }

  return (
    <li className="space-y-2 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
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
                className="min-w-0 flex-1 basis-48 rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-sm text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none"
              />
              <button
                type="submit"
                disabled={pending}
                className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
              >
                Enregistrer
              </button>
              <button type="button" onClick={() => setEditing(false)} className="rounded-lg px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg">
                Annuler
              </button>
            </form>
          ) : (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 font-medium break-words">{member.name}</span>
              {isSelf && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">vous</span>}
              {!canManage && (
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    member.role === "admin" ? "bg-success-soft text-success" : "bg-surface-2 text-muted"
                  }`}
                >
                  {ROLES[member.role]}
                </span>
              )}
            </p>
          )}
          {member.email && <p className="truncate text-sm text-fg-2">{member.email}</p>}
          <p className="text-xs text-muted">{member.status}</p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {canRename && !editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="rounded-lg border border-line-strong px-3 py-1.5 text-sm font-medium hover:bg-surface-2"
            >
              Renommer
            </button>
          )}
          {canManage && (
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
              className="rounded-lg border border-line-strong bg-surface px-2 py-1.5 text-sm text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none disabled:opacity-60"
            >
              <option value="membre">{ROLES.membre}</option>
              <option value="admin">{ROLES.admin}</option>
            </select>
          )}
          {canManage && !isSelf && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (confirm(`Retirer ${member.name} de l'équipe ? Son compte est supprimé ; ses notes et brouillons restent.`)) {
                  run(() => removeMember(member.id));
                }
              }}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-danger hover:bg-danger-soft disabled:opacity-60"
            >
              Retirer
            </button>
          )}
        </div>
      </div>
      {result?.error && !pending && <p role="alert" className="text-sm text-danger">{result.error}</p>}
      {result?.message && !pending && <p role="status" className="text-sm text-success">{result.message}</p>}
    </li>
  );
}
