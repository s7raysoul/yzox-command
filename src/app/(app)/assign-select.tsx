"use client";

import { LoaderCircle } from "lucide-react";
import { useState, useTransition } from "react";
import { cn } from "@/components/ui/cn";
import { selectClass } from "@/components/ui/field";
import { assignDraft } from "./assign-actions";

export type Member = { id: string; name: string };

/** Choix du membre responsable d'un brouillon (liste « À valider » et page du brouillon). */
export function AssignSelect({ draftId, assignedTo, members }: { draftId: string; assignedTo: string | null; members: Member[] }) {
  const [value, setValue] = useState(assignedTo ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <span className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <label className="flex min-w-0 items-center gap-2">
        <span className="shrink-0 text-small text-muted">Attribué à</span>
        <span className="w-48 max-w-full min-w-0">
          <select
            value={value}
            disabled={pending}
            aria-busy={pending || undefined}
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
            // 40 px au doigt, 32 px sur ordinateur (comme les petits boutons).
            className={cn(selectClass, "truncate pointer-fine:lg:h-8")}
          >
            <option value="">Non attribué</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </span>
        {pending && <LoaderCircle className="size-4 animate-spin text-muted motion-reduce:animate-none" aria-hidden />}
      </label>
      {error && (
        <span role="alert" className="text-small text-danger">
          {error}
        </span>
      )}
    </span>
  );
}
