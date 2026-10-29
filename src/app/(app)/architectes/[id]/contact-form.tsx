"use client";

import { startTransition, useActionState, useState } from "react";
import { updateArchitect } from "../actions";

const inputClass =
  "mt-1 block w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none";

/** Correction manuelle des coordonnées, repliée par défaut. */
export function ContactForm({
  architectId,
  email,
  website,
  phone,
}: {
  architectId: string;
  email: string | null;
  website: string | null;
  phone: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(updateArchitect.bind(null, architectId), null);

  if (!open) {
    return (
      <div className="space-y-1">
        <button type="button" onClick={() => setOpen(true)} className="text-sm font-medium text-accent hover:underline">
          Modifier les coordonnées
        </button>
        {state?.message && (
          <p role="status" className="text-xs text-success">
            {state.message}
          </p>
        )}
      </div>
    );
  }

  return (
    <form
      action={formAction}
      // Soumission manuelle : évite que React vide le formulaire quand la validation échoue.
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="space-y-3 border-t border-line pt-4"
    >
      <label className="block">
        <span className="text-sm font-medium text-fg-2">E-mail professionnel</span>
        <input name="email" type="email" defaultValue={email ?? ""} placeholder="info@bureau.ch" className={inputClass} />
      </label>
      <label className="block">
        <span className="text-sm font-medium text-fg-2">Site web</span>
        <input name="website" inputMode="url" defaultValue={website ?? ""} placeholder="https://www.bureau.ch" className={inputClass} />
      </label>
      <label className="block">
        <span className="text-sm font-medium text-fg-2">Téléphone</span>
        <input name="phone" type="tel" maxLength={40} defaultValue={phone ?? ""} className={inputClass} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
        >
          {pending ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-lg px-3 py-2 text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg"
        >
          Fermer
        </button>
      </div>
      {state?.message && !pending && (
        <p role="status" className="text-sm text-success">
          {state.message}
        </p>
      )}
      {state?.error && !pending && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}
