"use client";

import { useActionState } from "react";
import { Bouton } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { MessageConnexion } from "../message-connexion";
import { PARAM_VERS } from "@/lib/apres-connexion";
import { signIn, type LoginState } from "./actions";

/** vers : l'adresse où mener après la connexion (déjà triée par versSur) ; l'accueil n'est pas écrit. */
export function LoginForm({ vers = "/" }: { vers?: string }) {
  const [state, formAction, pending] = useActionState<LoginState, FormData>(signIn, {});

  return (
    <form action={formAction} className="space-y-5">
      {vers !== "/" && <input type="hidden" name={PARAM_VERS} value={vers} />}
      <Champ label="E-mail" name="email" type="email" autoComplete="email" required defaultValue={state.email} />
      <Champ label="Mot de passe" name="password" type="password" autoComplete="current-password" required />
      {state.error && <MessageConnexion>{state.error}</MessageConnexion>}
      <Bouton type="submit" large enCours={pending}>
        {pending ? "Connexion…" : "Se connecter"}
      </Bouton>
    </form>
  );
}
