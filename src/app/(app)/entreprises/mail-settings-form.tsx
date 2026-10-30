"use client";

import { MailCheck } from "lucide-react";
import { startTransition, useActionState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, FormMessage, inputClass } from "@/components/ui/field";
import type { MailSettingsState } from "./mail-actions";

type Summary = { smtp_host: string; smtp_port: number; smtp_user: string; from_name: string | null; verified_at: string | null } | null;

/** Boîte e-mail d'envoi (Infomaniak) : adresse, nom affiché, mot de passe et serveur, vérifiés à l'enregistrement. */
export function MailSettingsForm({
  summary,
  defaultEmail,
  defaultName,
  action,
}: {
  summary: Summary;
  defaultEmail: string | null;
  defaultName: string;
  action: (state: MailSettingsState, formData: FormData) => Promise<MailSettingsState>;
}) {
  const [state, formAction, pending] = useActionState(action, null);

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="space-y-5"
    >
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Adresse e-mail d'envoi">
          <input name="smtp_user" type="email" required defaultValue={summary?.smtp_user ?? defaultEmail ?? ""} className={inputClass} />
        </Field>
        <Field label="Nom affiché" hint="Nom que voit le destinataire.">
          <input name="from_name" defaultValue={summary?.from_name ?? defaultName} className={inputClass} />
        </Field>
        <Field
          label="Mot de passe de la boîte e-mail"
          hint="Chiffré avant d'être enregistré, jamais réaffiché. Avec la double authentification Infomaniak, utilisez un mot de passe d'application."
        >
          <input
            name="smtp_password"
            type="password"
            autoComplete="new-password"
            placeholder={summary ? "Laisser vide pour garder l'actuel" : ""}
            className={inputClass}
          />
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-3">
          <Field label="Serveur">
            <input name="smtp_host" defaultValue={summary?.smtp_host ?? "mail.infomaniak.com"} className={inputClass} />
          </Field>
          <Field label="Port">
            <input name="smtp_port" type="number" defaultValue={summary?.smtp_port ?? 465} className={cn(inputClass, "tabular-nums")} />
          </Field>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" loading={pending} icon={<MailCheck aria-hidden />} className="max-sm:w-full">
          {pending ? "Vérification…" : "Enregistrer et vérifier"}
        </Button>
        <p className="text-small text-muted max-sm:hidden">Un essai de connexion est fait à chaque enregistrement.</p>
      </div>
      {state?.message && !pending && <FormMessage tone="success">{state.message}</FormMessage>}
      {state?.error && !pending && <FormMessage>{state.error}</FormMessage>}
    </form>
  );
}
