"use client";

import { startTransition, useActionState, useState } from "react";
import { OUTCOMES, OUTCOMES_WITH_AMOUNT } from "@/offers/outcomes";
import { updateOutcome } from "./actions";

const inputClass =
  "mt-1 block w-full min-w-0 rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-sm text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none";

/** Mise à jour du suivi d'un envoi, repliée par défaut pour garder les colonnes lisibles. */
export function OutcomeForm({
  draftId,
  projectTitle,
  outcome,
  amount,
  note,
  nextActionOn,
}: {
  draftId: string;
  /** Titre du projet, pour distinguer les boutons « Mettre à jour » des lecteurs d'écran. */
  projectTitle: string;
  outcome: string;
  amount: number | null;
  note: string | null;
  nextActionOn: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(outcome);
  const [state, formAction, pending] = useActionState(updateOutcome.bind(null, draftId), null);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Mettre à jour le suivi : ${projectTitle.length > 80 ? `${projectTitle.slice(0, 79)}…` : projectTitle}`}
        className="text-sm font-medium text-accent hover:underline"
      >
        Mettre à jour
      </button>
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
      className="space-y-2.5 border-t border-line pt-3"
    >
      <label className="block">
        <span className="text-xs font-medium text-fg-2">Résultat</span>
        <select name="outcome" value={selected} onChange={(e) => setSelected(e.target.value)} className={inputClass}>
          {OUTCOMES.map((o) => (
            <option key={o.code} value={o.code}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      {/* Champ masqué mais toujours envoyé : le montant n'est pas perdu si l'on revient à « Visite ». */}
      <label className={OUTCOMES_WITH_AMOUNT.includes(selected) ? "block" : "hidden"}>
        <span className="text-xs font-medium text-fg-2">Montant (CHF)</span>
        <input
          name="outcome_amount"
          inputMode="decimal"
          defaultValue={amount ?? ""}
          placeholder="12'500"
          className={inputClass}
        />
      </label>
      <label className="block">
        <span className="text-xs font-medium text-fg-2">Prochaine action le</span>
        <input name="next_action_on" type="date" defaultValue={nextActionOn ?? ""} className={inputClass} />
      </label>
      <label className="block">
        <span className="text-xs font-medium text-fg-2">Note</span>
        <textarea name="outcome_note" rows={3} maxLength={2000} defaultValue={note ?? ""} className={inputClass} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
        >
          {pending ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-lg px-2 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg"
        >
          Fermer
        </button>
      </div>
      {state?.message && !pending && (
        <p role="status" className="text-xs text-success">
          {state.message}
        </p>
      )}
      {state?.error && !pending && (
        <p role="alert" className="text-xs text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}
