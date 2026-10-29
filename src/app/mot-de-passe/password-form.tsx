"use client";

import { useActionState } from "react";
import { PASSWORD_MIN } from "@/team/rules";
import { setPassword, type PasswordState } from "./actions";

const inputClass =
  "mt-1 block w-full rounded-lg border border-line-strong bg-surface px-3 py-2 text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none";

export function PasswordForm({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState<PasswordState, FormData>(setPassword, null);

  return (
    <form action={formAction} className="space-y-4">
      {/* Aide aux gestionnaires de mots de passe : le compte concerné. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <label className="block">
        <span className="text-sm font-medium text-fg-2">Nouveau mot de passe</span>
        <input name="password" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} className={inputClass} />
        <span className="mt-1 block text-xs text-muted">{PASSWORD_MIN} caractères au minimum.</span>
      </label>
      <label className="block">
        <span className="text-sm font-medium text-fg-2">Confirmation</span>
        <input name="confirmation" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} className={inputClass} />
      </label>
      {state?.error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-lg bg-accent px-4 py-2.5 font-medium text-white hover:bg-accent-hover disabled:opacity-60"
      >
        {pending ? "Enregistrement…" : "Enregistrer le mot de passe"}
      </button>
    </form>
  );
}
