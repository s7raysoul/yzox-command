"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, inputClass } from "@/components/ui/field";
import { PASSWORD_MIN } from "@/team/rules";
import { setPassword, type PasswordState } from "./actions";

export function PasswordForm({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState<PasswordState, FormData>(setPassword, null);

  return (
    <form action={formAction} className="space-y-5">
      {/* Aide aux gestionnaires de mots de passe : le compte concerné. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <Field label="Nouveau mot de passe" hint={`${PASSWORD_MIN} caractères au minimum.`}>
        <input name="password" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} className={inputClass} />
      </Field>
      <Field label="Confirmation">
        <input name="confirmation" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} className={inputClass} />
      </Field>
      {state?.error && <FormMessage>{state.error}</FormMessage>}
      <Button type="submit" variant="primary" loading={pending} className="w-full">
        {pending ? "Enregistrement…" : "Enregistrer le mot de passe"}
      </Button>
    </form>
  );
}
