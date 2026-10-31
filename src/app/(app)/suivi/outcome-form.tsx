"use client";

import { PenLine } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, FormMessage, inputClass, labelClass, textareaClass } from "@/components/ui/field";
import { OUTCOMES, OUTCOMES_WITH_AMOUNT, type OutcomeState } from "@/offers/outcomes";
import { STAGE_DOTS } from "./stages";

/**
 * Mise à jour du suivi d'un envoi d'offre ou d'un devis sur plans, repliée par défaut pour garder les colonnes lisibles.
 * action : Server Action déjà liée à l'envoi ou au devis (updateOutcome ou updateQuoteOutcome).
 */
export function OutcomeForm({
  action,
  title,
  outcome,
  amount,
  note,
  nextActionOn,
}: {
  action: (prev: OutcomeState, formData: FormData) => Promise<OutcomeState>;
  /** Titre du projet ou du devis, pour distinguer les boutons « Mettre à jour » des lecteurs d'écran. */
  title: string;
  outcome: string;
  amount: number | null;
  note: string | null;
  nextActionOn: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(outcome);
  const [state, formAction, pending] = useActionState(action, null);

  if (!open) {
    return (
      <Button
        size="sm"
        icon={<PenLine aria-hidden />}
        onClick={() => setOpen(true)}
        aria-label={`Mettre à jour le suivi : ${title.length > 80 ? `${title.slice(0, 79)}…` : title}`}
      >
        Mettre à jour
      </Button>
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
      className="space-y-4 rounded-row border border-line bg-surface-2 p-3 sm:p-4"
    >
      {/* Résultat : une touche par étape plutôt qu'une liste déroulante (plus simple au doigt). */}
      <fieldset>
        <legend className={labelClass}>Résultat</legend>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {OUTCOMES.map((o) => (
            <label key={o.code} className="relative min-w-0">
              <input
                type="radio"
                name="outcome"
                value={o.code}
                checked={selected === o.code}
                onChange={(e) => setSelected(e.target.value)}
                className="peer sr-only"
              />
              <span
                className={cn(
                  "flex min-h-10 cursor-pointer items-center gap-2 rounded-control border border-line-strong bg-surface px-2.5 py-1.5 text-small leading-tight font-medium text-fg-2 transition-colors",
                  "hover:border-faint hover:text-fg",
                  "peer-checked:border-accent peer-checked:bg-accent-soft peer-checked:text-fg",
                  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
                )}
              >
                <span className={cn("size-2 shrink-0 rounded-full", STAGE_DOTS[o.code])} aria-hidden />
                {o.label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {/* Champ masqué mais toujours envoyé : le montant n'est pas perdu si l'on revient à « Visite ». */}
      <Field label="Montant (CHF)" className={OUTCOMES_WITH_AMOUNT.includes(selected) ? undefined : "hidden"}>
        <input name="outcome_amount" inputMode="decimal" defaultValue={amount ?? ""} placeholder="12'500" className={cn(inputClass, "tabular-nums")} />
      </Field>
      <Field label="Prochaine action le">
        <input name="next_action_on" type="date" defaultValue={nextActionOn ?? ""} className={inputClass} />
      </Field>
      <Field label="Note">
        <textarea name="outcome_note" rows={3} maxLength={2000} defaultValue={note ?? ""} className={textareaClass} />
      </Field>
      {state?.message && !pending && <FormMessage tone="success">{state.message}</FormMessage>}
      {state?.error && !pending && <FormMessage>{state.error}</FormMessage>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" loading={pending} className="max-sm:flex-1">
          {pending ? "Enregistrement…" : "Enregistrer"}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Fermer
        </Button>
      </div>
    </form>
  );
}
