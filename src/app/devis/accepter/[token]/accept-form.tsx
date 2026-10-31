"use client";

import { CircleCheck } from "lucide-react";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, checkClass, inputClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { cn } from "@/components/ui/cn";
import { acceptQuoteAction, type AcceptState } from "./actions";

/** Nom du client et case d'accord ; une fois l'acceptation enregistrée, le formulaire laisse place au remerciement. */
export function AcceptForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState<AcceptState, FormData>(acceptQuoteAction.bind(null, token), null);

  if (state?.message) {
    return (
      <Notice tone="success" icon={<CircleCheck aria-hidden />}>
        <span role="status">{state.message}</span>
      </Notice>
    );
  }

  return (
    <form action={formAction} className="space-y-5">
      <Field label="Nom et prénom">
        <input name="name" required minLength={2} maxLength={120} autoComplete="name" className={inputClass} />
      </Field>
      <label className="flex items-start gap-2.5 text-body text-fg">
        <input type="checkbox" name="agree" required className={cn(checkClass, "mt-1")} />
        J&apos;accepte ce devis et ses conditions
      </label>
      {state?.error && <FormMessage>{state.error}</FormMessage>}
      <Button type="submit" variant="primary" loading={pending} className="w-full">
        {pending ? "Enregistrement…" : "Accepter le devis"}
      </Button>
    </form>
  );
}
