"use client";

import { useActionState } from "react";
import { NAME_MAX, ROLES } from "@/team/rules";
import { inviteMember, type TeamState } from "./actions";

const inputClass =
  "mt-1 block w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 py-2 text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none";

/** Formulaire d'invitation : vidé après l'envoi, gardé tel quel en cas d'erreur (valeurs renvoyées par l'action). */
export function InviteForm() {
  const [state, formAction, pending] = useActionState<TeamState, FormData>(inviteMember, null);

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block min-w-0">
          <span className="text-sm font-medium text-fg-2">E-mail</span>
          <input name="email" type="email" required autoComplete="off" defaultValue={state?.values?.email} className={inputClass} />
        </label>
        <label className="block min-w-0">
          <span className="text-sm font-medium text-fg-2">Nom</span>
          <input
            name="full_name"
            required
            maxLength={NAME_MAX}
            autoComplete="off"
            placeholder="Prénom Nom"
            defaultValue={state?.values?.name}
            className={inputClass}
          />
        </label>
        <label className="block min-w-0">
          <span className="text-sm font-medium text-fg-2">Rôle</span>
          <select name="role" defaultValue={state?.values?.role ?? "membre"} className={inputClass}>
            <option value="membre">{ROLES.membre}</option>
            <option value="admin">{ROLES.admin}</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
        >
          {pending ? "Envoi…" : "Envoyer l'invitation"}
        </button>
        {state?.message && !pending && <span role="status" className="text-sm text-success">{state.message}</span>}
        {state?.error && !pending && <span role="alert" className="text-sm text-danger">{state.error}</span>}
      </div>
    </form>
  );
}
