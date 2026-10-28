"use client";

import { useActionState } from "react";
import type { DraftActionState } from "./actions";

export function GenerateButton({
  action,
  label,
  confirmMessage,
}: {
  action: () => Promise<DraftActionState>;
  label: string;
  confirmMessage?: string;
}) {
  const [state, formAction, pending] = useActionState<DraftActionState, FormData>(action, null);

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (confirmMessage && !confirm(confirmMessage)) e.preventDefault();
      }}
      className="flex flex-wrap items-center gap-2"
    >
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
      >
        {pending ? "Rédaction par l'IA…" : label}
      </button>
      {pending && <span className="text-xs text-slate-500">Environ une minute.</span>}
      {state?.error && (
        <span role="alert" className="text-sm text-red-700">
          {state.error}
        </span>
      )}
    </form>
  );
}
