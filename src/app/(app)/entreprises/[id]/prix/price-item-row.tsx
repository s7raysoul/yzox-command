"use client";

import { startTransition, useActionState, useState, useTransition } from "react";
import { formatAmount } from "@/estimates/numbers";
import { deletePriceItem, savePriceItem } from "./actions";

type ActionResult = { error?: string; message?: string } | null;
type Item = { id: string; cfc: string | null; designation: string; unit: string | null; unit_price: number; notes: string | null };

const inputClass =
  "mt-1 block w-full min-w-0 rounded-lg border border-line-strong bg-surface px-2.5 py-1.5 text-sm text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none";

/** Champs d'un prix unitaire, communs à l'ajout et à la modification. */
function PriceFields({ item }: { item?: Item }) {
  return (
    <div className="grid gap-3 sm:grid-cols-[7rem_minmax(0,1fr)_6rem_9rem]">
      <label className="block min-w-0">
        <span className="text-xs font-medium text-fg-2">CFC</span>
        <input name="cfc" maxLength={30} defaultValue={item?.cfc ?? ""} placeholder="281.1" className={inputClass} />
      </label>
      <label className="block min-w-0">
        <span className="text-xs font-medium text-fg-2">Désignation</span>
        <input name="designation" required maxLength={500} defaultValue={item?.designation ?? ""} className={inputClass} />
      </label>
      <label className="block min-w-0">
        <span className="text-xs font-medium text-fg-2">Unité</span>
        <input name="unit" maxLength={20} defaultValue={item?.unit ?? ""} placeholder="m2" className={inputClass} />
      </label>
      <label className="block min-w-0">
        <span className="text-xs font-medium text-fg-2">Prix unitaire CHF</span>
        <input
          name="unit_price"
          required
          inputMode="decimal"
          defaultValue={item ? String(item.unit_price) : ""}
          placeholder="45.50"
          className={inputClass}
        />
      </label>
      <label className="block min-w-0 sm:col-span-4">
        <span className="text-xs font-medium text-fg-2">Notes (facultatif)</span>
        <input name="notes" maxLength={1000} defaultValue={item?.notes ?? ""} className={inputClass} />
      </label>
    </div>
  );
}

function Feedback({ state, pending }: { state: ActionResult; pending: boolean }) {
  if (pending || !state) return null;
  if (state.error) {
    return (
      <span role="alert" className="text-sm text-danger">
        {state.error}
      </span>
    );
  }
  return state.message ? (
    <span role="status" className="text-sm text-success">
      {state.message}
    </span>
  ) : null;
}

/** Ajout d'un prix unitaire, replié par défaut. */
export function AddPriceItemForm({ action }: { action: (state: ActionResult, formData: FormData) => Promise<ActionResult> }) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, pending] = useActionState(async (prev: ActionResult, formData: FormData) => {
    const result = await action(prev, formData);
    // Formulaire vidé après un ajout réussi, gardé tel quel en cas d'erreur.
    if (!result?.error) setFormKey((k) => k + 1);
    return result;
  }, null);

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover"
        >
          Ajouter un prix
        </button>
        <Feedback state={state} pending={pending} />
      </div>
    );
  }

  return (
    <form
      key={formKey}
      action={formAction}
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="space-y-3 rounded-xl border border-line bg-surface-2 p-4"
    >
      <PriceFields />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
        >
          {pending ? "Enregistrement…" : "Ajouter"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-lg px-3 py-2 text-sm font-medium text-muted hover:bg-surface hover:text-fg"
        >
          Fermer
        </button>
        <Feedback state={state} pending={pending} />
      </div>
    </form>
  );
}

/** Ligne de la bibliothèque : lecture, modification sur place et suppression. */
export function PriceItemRow({ item }: { item: Item }) {
  const [editing, setEditing] = useState(false);
  const [state, formAction, pending] = useActionState(async (prev: ActionResult, formData: FormData) => {
    const result = await savePriceItem(item.id, prev, formData);
    if (!result?.error) setEditing(false);
    return result;
  }, null);
  const [deleting, startDelete] = useTransition();
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // Nom accessible des boutons : la désignation distingue les centaines de « Modifier » et « Supprimer » de la liste.
  const label = item.designation.length > 60 ? `${item.designation.slice(0, 59)}…` : item.designation;

  if (editing) {
    return (
      <tr>
        <td colSpan={5} className="py-3">
          <form
            action={formAction}
            onSubmit={(e) => {
              e.preventDefault();
              const formData = new FormData(e.currentTarget);
              startTransition(() => formAction(formData));
            }}
            className="space-y-3 rounded-xl border border-line bg-surface-2 p-3"
          >
            <PriceFields item={item} />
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
                onClick={() => setEditing(false)}
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface hover:text-fg"
              >
                Annuler
              </button>
              <Feedback state={state} pending={pending} />
            </div>
          </form>
        </td>
      </tr>
    );
  }

  return (
    <tr className="align-top">
      <td className="py-2.5 pr-2 whitespace-nowrap text-fg-2">{item.cfc ?? <span className="text-faint">—</span>}</td>
      <td className="max-w-md px-2 py-2.5">
        <p className="line-clamp-2">{item.designation}</p>
        {item.notes && <p className="line-clamp-1 text-xs text-muted">{item.notes}</p>}
      </td>
      <td className="px-2 py-2.5 whitespace-nowrap text-fg-2">{item.unit ?? <span className="text-faint">—</span>}</td>
      <td className="px-2 py-2.5 text-right whitespace-nowrap">{formatAmount(Number(item.unit_price))}</td>
      <td className="py-2 pl-2 text-right whitespace-nowrap">
        <button
          type="button"
          onClick={() => setEditing(true)}
          aria-label={`Modifier « ${label} »`}
          className="rounded-lg px-2.5 py-1 text-sm font-medium text-accent hover:bg-accent-soft"
        >
          Modifier
        </button>
        <button
          type="button"
          disabled={deleting}
          onClick={() => {
            if (!confirm(`Supprimer « ${item.designation.slice(0, 80)} » de la bibliothèque ?`)) return;
            setDeleteError(null);
            startDelete(async () => {
              const result = await deletePriceItem(item.id);
              if (result.error) setDeleteError(result.error);
            });
          }}
          aria-label={`Supprimer « ${label} »`}
          className="rounded-lg px-2.5 py-1 text-sm font-medium text-danger hover:bg-danger-soft disabled:opacity-60"
        >
          {deleting ? "Suppression…" : "Supprimer"}
        </button>
        {deleteError && (
          <p role="alert" className="text-xs text-danger">
            {deleteError}
          </p>
        )}
      </td>
    </tr>
  );
}
