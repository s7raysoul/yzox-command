"use client";

import { useState, useTransition } from "react";
import { assignDraft } from "./assign-actions";

export type Member = { id: string; name: string };

/** Choix du membre responsable d'un brouillon (liste « À valider » et page du brouillon). */
export function AssignSelect({ draftId, assignedTo, members }: { draftId: string; assignedTo: string | null; members: Member[] }) {
  const [value, setValue] = useState(assignedTo ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <span className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <label className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 text-muted">Attribué à</span>
        <select
          value={value}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.value;
            const previous = value;
            setValue(next);
            setError(null);
            startTransition(async () => {
              const result = await assignDraft(draftId, next || null);
              if (result?.error) {
                setValue(previous);
                setError(result.error);
              }
            });
          }}
          className="max-w-full min-w-0 truncate rounded-lg border border-line-strong bg-surface px-2 py-1 text-sm text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none disabled:opacity-60"
        >
          <option value="">Personne</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      {error && (
        <span role="alert" className="text-xs text-danger">
          {error}
        </span>
      )}
    </span>
  );
}
