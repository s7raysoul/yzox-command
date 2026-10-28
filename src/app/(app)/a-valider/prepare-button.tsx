"use client";

import { useActionState } from "react";
import { prepareDrafts, type DraftActionState } from "../projets/[id]/offre/actions";

export function PrepareButton() {
  const [state, formAction, pending] = useActionState<DraftActionState, FormData>(prepareDrafts, null);

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-3">
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
      >
        {pending ? "Rédaction des brouillons…" : "Préparer les brouillons de la semaine"}
      </button>
      {pending && <span className="text-sm text-slate-500">Environ une minute par brouillon.</span>}
      {!pending && state?.message && <span role="status" className="text-sm text-emerald-700">{state.message}</span>}
      {!pending && state?.error && <span role="alert" className="text-sm text-red-700">{state.error}</span>}
    </form>
  );
}
