"use client";

import { startTransition, useActionState } from "react";
import type { MailSettingsState } from "./mail-actions";

const inputClass =
  "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30 focus:outline-none";

type Summary = { smtp_host: string; smtp_port: number; smtp_user: string; from_name: string | null; verified_at: string | null } | null;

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
      className="space-y-4"
    >
      <p className="text-sm text-slate-600">
        {summary
          ? summary.verified_at
            ? `Envoi configuré depuis ${summary.smtp_user} — connexion vérifiée.`
            : `Envoi configuré depuis ${summary.smtp_user} — connexion non vérifiée.`
          : "Pas encore configuré. Les e-mails validés partiront de cette adresse, avec une copie dans votre boîte."}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-medium text-slate-700">Adresse e-mail d&apos;envoi</span>
          <input name="smtp_user" type="email" required defaultValue={summary?.smtp_user ?? defaultEmail ?? ""} className={inputClass} />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-slate-700">Nom affiché</span>
          <input name="from_name" defaultValue={summary?.from_name ?? defaultName} className={inputClass} />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-slate-700">Mot de passe de la boîte e-mail</span>
          <input
            name="smtp_password"
            type="password"
            autoComplete="new-password"
            placeholder={summary ? "Laisser vide pour garder l'actuel" : ""}
            className={inputClass}
          />
          <span className="mt-1 block text-xs text-slate-500">
            Chiffré avant d&apos;être enregistré, jamais réaffiché. Avec la double authentification Infomaniak, utilisez un mot de passe d&apos;application.
          </span>
        </label>
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          <label className="block">
            <span className="text-sm font-medium text-slate-700">Serveur</span>
            <input name="smtp_host" defaultValue={summary?.smtp_host ?? "mail.infomaniak.com"} className={inputClass} />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-slate-700">Port</span>
            <input name="smtp_port" type="number" defaultValue={summary?.smtp_port ?? 465} className={inputClass} />
          </label>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {pending ? "Vérification…" : "Enregistrer et vérifier"}
        </button>
        {state?.message && !pending && <span role="status" className="text-sm text-emerald-700">{state.message}</span>}
        {state?.error && !pending && <span role="alert" className="text-sm text-red-700">{state.error}</span>}
      </div>
    </form>
  );
}
