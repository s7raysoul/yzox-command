"use client";

import { CircleCheck, PenLine } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, checkClass, inputClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { cn } from "@/components/ui/cn";
import { ACCEPTED_NAME_MAX, ACCEPTED_NAME_MIN, acceptConsent } from "@/quotes/client-space-rules";
import { acceptQuoteAction, type AcceptState } from "./actions";
import { SignedSelection, useChosenCount } from "./options";
import { SignaturePad } from "./signature-pad";

/**
 * Nom et prénom, signature au doigt et case d'accord. Une fois l'acceptation enregistrée, la page est rechargée depuis
 * le serveur : elle s'ouvre sur le remerciement et les prochaines étapes (ancre « merci »).
 */
export function AcceptForm({ token }: { token: string }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState<AcceptState, FormData>(acceptQuoteAction.bind(null, token), null);
  const [hasInk, setHasInk] = useState(false);
  const [missingSignature, setMissingSignature] = useState(false);
  // Champs contrôlés : React vide le formulaire après chaque envoi, ils restent remplis après un refus.
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  // Le texte de la case dit si des options font partie de ce qui est signé (le serveur garde le même).
  const consent = acceptConsent(useChosenCount());

  useEffect(() => {
    if (!state?.message) return;
    window.history.replaceState(null, "", "#merci");
    router.refresh();
  }, [state, router]);

  if (state?.message) {
    return (
      <Notice tone="success" icon={<CircleCheck aria-hidden />}>
        <span role="status">{state.message}</span>
      </Notice>
    );
  }

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        // Sans signature, le formulaire n'est pas envoyé : le cadre est signalé tout de suite.
        if (!hasInk) {
          e.preventDefault();
          setMissingSignature(true);
        }
      }}
      className="space-y-5"
    >
      <SignedSelection />
      <Field label="Nom et prénom">
        <input
          name="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          minLength={ACCEPTED_NAME_MIN}
          maxLength={ACCEPTED_NAME_MAX}
          autoComplete="name"
          className={inputClass}
        />
      </Field>
      <div>
        <SignaturePad
          name="signature"
          disabled={pending}
          invalid={missingSignature && !hasInk}
          onInkChange={(ink) => {
            setHasInk(ink);
            if (ink) setMissingSignature(false);
          }}
        />
        {missingSignature && !hasInk && (
          <p role="alert" className="mt-1.5 text-small text-danger">
            Signez dans le cadre avant d&apos;accepter.
          </p>
        )}
      </div>
      <label className="flex items-start gap-2.5 text-body text-fg">
        <input type="checkbox" name="agree" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} required className={cn(checkClass, "mt-1")} />
        {consent}
      </label>
      {state?.error && <FormMessage>{state.error}</FormMessage>}
      <Button type="submit" variant="primary" icon={<PenLine aria-hidden />} loading={pending} className="h-12 w-full text-body">
        {pending ? "Enregistrement…" : "Signer et accepter"}
      </Button>
    </form>
  );
}
