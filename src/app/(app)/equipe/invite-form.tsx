"use client";

import { Send } from "lucide-react";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, inputClass, selectClass } from "@/components/ui/field";
import { NAME_MAX, ROLES } from "@/team/rules";
import { inviteMember, type TeamState } from "./actions";

/** Formulaire d'invitation : vidé après l'envoi, gardé tel quel en cas d'erreur (valeurs renvoyées par l'action). */
export function InviteForm() {
  const [state, formAction, pending] = useActionState<TeamState, FormData>(inviteMember, null);

  return (
    <form action={formAction} className="space-y-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="E-mail">
          <input name="email" type="email" required autoComplete="off" defaultValue={state?.values?.email} className={inputClass} />
        </Field>
        <Field label="Nom">
          <input
            name="full_name"
            required
            maxLength={NAME_MAX}
            autoComplete="off"
            placeholder="Prénom Nom"
            defaultValue={state?.values?.name}
            className={inputClass}
          />
        </Field>
        <Field label="Rôle" hint="Membre suffit pour le travail de tous les jours.">
          <select name="role" defaultValue={state?.values?.role ?? "membre"} className={selectClass}>
            <option value="membre">{ROLES.membre}</option>
            <option value="admin">{ROLES.admin}</option>
          </select>
        </Field>
      </div>

      {state?.message && !pending && <FormMessage tone="success">{state.message}</FormMessage>}
      {state?.error && !pending && <FormMessage>{state.error}</FormMessage>}

      <div className="space-y-3">
        <Button type="submit" variant="primary" icon={<Send aria-hidden />} loading={pending} className="max-sm:w-full">
          {pending ? "Envoi…" : "Envoyer l'invitation"}
        </Button>
        <p className="text-small text-muted">
          L&apos;e-mail est envoyé par Supabase, le service de connexion. Lien expiré ? Invitez à nouveau la même adresse.
        </p>
      </div>
    </form>
  );
}
