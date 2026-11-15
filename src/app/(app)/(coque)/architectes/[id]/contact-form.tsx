"use client";

import { Pencil } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, inputClass } from "@/components/ui/field";
import { updateArchitect } from "../actions";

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
      <div className="space-y-2">
        <Button icon={<Pencil aria-hidden />} onClick={() => setOpen(true)}>
          Modifier les coordonnées
        </Button>
        {state?.message && (
          <p role="status" className="text-small text-success">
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
      className="w-full space-y-5 border-t border-line pt-5"
    >
      <Field label="E-mail professionnel">
        <input name="email" type="email" defaultValue={email ?? ""} placeholder="info@bureau.ch" className={inputClass} />
      </Field>
      <Field label="Site web">
        <input name="website" inputMode="url" defaultValue={website ?? ""} placeholder="https://www.bureau.ch" className={inputClass} />
      </Field>
      <Field label="Téléphone">
        <input name="phone" type="tel" maxLength={40} defaultValue={phone ?? ""} className={inputClass} />
      </Field>
      {state?.message && !pending && <FormMessage tone="success">{state.message}</FormMessage>}
      {state?.error && !pending && <FormMessage>{state.error}</FormMessage>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" loading={pending}>
          {pending ? "Enregistrement…" : "Enregistrer"}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Fermer
        </Button>
      </div>
    </form>
  );
}
