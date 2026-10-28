"use client";

import { useActionState } from "react";
import { collectNow, type CollectState } from "./actions";

export function CollectButton() {
  const [state, formAction, pending] = useActionState<CollectState, FormData>(collectNow, null);

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-3">
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
      >
        {pending ? "Collecte en cours…" : "Lancer la collecte"}
      </button>
      {pending && <span className="text-sm text-slate-500">Collecte puis analyse IA : cela peut prendre quelques minutes.</span>}
      {!pending && state?.message && (
        <span role="status" className={`text-sm ${state.error ? "text-red-700" : "text-emerald-700"}`}>
          {state.message}
        </span>
      )}
    </form>
  );
}
