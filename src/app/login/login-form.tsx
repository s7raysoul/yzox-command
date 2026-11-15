"use client";

import { useActionState } from "react";
import { Bouton } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { MessageConnexion } from "../message-connexion";
import { signIn, type LoginState } from "./actions";

export function LoginForm() {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(signIn, {});

  return (
    <form action={formAction} className="space-y-5">
      <Champ label="E-mail" name="email" type="email" autoComplete="email" required defaultValue={state.email} />
      <Champ label="Mot de passe" name="password" type="password" autoComplete="current-password" required />
      {state.error && <MessageConnexion>{state.error}</MessageConnexion>}
      <Bouton type="submit" large enCours={pending}>
        {pending ? "Connexion…" : "Se connecter"}
      </Bouton>
    </form>
  );
}
