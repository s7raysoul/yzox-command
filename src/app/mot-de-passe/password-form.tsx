"use client";

import { useActionState } from "react";
import { Bouton } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { PASSWORD_MIN } from "@/team/rules";
import { MessageConnexion } from "../message-connexion";
import { setPassword, type PasswordState } from "./actions";

export function PasswordForm({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState<PasswordState, FormData>(setPassword, null);

  return (
    <form action={formAction} className="space-y-5">
      {/* Aide aux gestionnaires de mots de passe : le compte concerné. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <Champ
        label="Nouveau mot de passe"
        aide={`${PASSWORD_MIN} caractères au minimum.`}
        name="password"
        type="password"
        autoComplete="new-password"
        required
        minLength={PASSWORD_MIN}
      />
      <Champ label="Confirmation" name="confirmation" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} />
      {state?.error && <MessageConnexion>{state.error}</MessageConnexion>}
      <Bouton type="submit" large enCours={pending}>
        {pending ? "Enregistrement…" : "Enregistrer le mot de passe"}
      </Bouton>
    </form>
  );
}
