"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { startTransition, useActionState, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, inputClass } from "@/components/ui/field";
import { formatAmount } from "@/estimates/numbers";
import { deletePriceItem, savePriceItem } from "./actions";

type ActionResult = { error?: string; message?: string } | null;
type Item = { id: string; cfc: string | null; designation: string; unit: string | null; unit_price: number; notes: string | null };

/** Champs d'un prix unitaire, communs à l'ajout et à la modification. */
function PriceFields({ item }: { item?: Item }) {
  return (
    <div className="grid gap-4 sm:grid-cols-[7rem_minmax(0,1fr)_6rem_9rem]">
      <Field label="CFC">
        <input name="cfc" maxLength={30} defaultValue={item?.cfc ?? ""} placeholder="281.1" className={cn(inputClass, "tabular-nums")} />
      </Field>
      <Field label="Désignation">
        <input name="designation" required maxLength={500} defaultValue={item?.designation ?? ""} className={inputClass} />
      </Field>
      <Field label="Unité">
        <input name="unit" maxLength={20} defaultValue={item?.unit ?? ""} placeholder="m2" className={inputClass} />
      </Field>
      <Field label="Prix unitaire CHF">
        <input
          name="unit_price"
          required
          inputMode="decimal"
          defaultValue={item ? String(item.unit_price) : ""}
          placeholder="45.50"
          className={cn(inputClass, "text-right tabular-nums")}
        />
      </Field>
      <Field label="Notes" optional className="sm:col-span-4">
        <input name="notes" maxLength={1000} defaultValue={item?.notes ?? ""} className={inputClass} />
      </Field>
    </div>
  );
}

function Feedback({ state, pending }: { state: ActionResult; pending: boolean }) {
  if (pending || !state) return null;
  if (state.error) {
    return (
      <span role="alert" className="text-small text-danger">
        {state.error}
      </span>
    );
  }
  return state.message ? (
    <span role="status" className="text-small text-success">
      {state.message}
    </span>
  ) : null;
}

/**
 * Barre d'outils de la liste (recherche passée en toolbar) et ajout d'un prix unitaire, replié par défaut :
 * le formulaire s'ouvre sous la barre.
 */
export function AddPriceItemForm({
  action,
  toolbar,
}: {
  action: (state: ActionResult, formData: FormData) => Promise<ActionResult>;
  toolbar?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, pending] = useActionState(async (prev: ActionResult, formData: FormData) => {
    const result = await action(prev, formData);
    // Formulaire vidé après un ajout réussi, gardé tel quel en cas d'erreur.
    if (!result?.error) setFormKey((k) => k + 1);
    return result;
  }, null);

  return (
    <div className="space-y-4 px-5 pb-4 lg:px-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {toolbar}
        {!open && (
          <div className="flex flex-wrap items-center gap-3 sm:flex-row-reverse">
            <Button icon={<Plus aria-hidden />} onClick={() => setOpen(true)}>
              Ajouter un prix
            </Button>
            <Feedback state={state} pending={pending} />
          </div>
        )}
      </div>

      {open && (
        <form
          key={formKey}
          action={formAction}
          onSubmit={(e) => {
            e.preventDefault();
            const formData = new FormData(e.currentTarget);
            startTransition(() => formAction(formData));
          }}
          className="space-y-4 rounded-row border border-line bg-surface-2 p-4 lg:p-5"
        >
          <h3 className="font-display text-section text-fg">Nouveau prix</h3>
          <PriceFields />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="primary" loading={pending}>
              {pending ? "Enregistrement…" : "Ajouter"}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Fermer
            </Button>
            <Feedback state={state} pending={pending} />
          </div>
        </form>
      )}
    </div>
  );
}

// Téléphone (< 768 px) : chaque ligne du tableau devient un bloc (désignation, puis CFC, unité et prix, puis actions).
const cellClass = "px-3 py-3 max-md:p-0";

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
      <tr className="max-md:block">
        <td colSpan={5} className="px-5 py-3 max-md:block lg:px-6">
          <form
            action={formAction}
            onSubmit={(e) => {
              e.preventDefault();
              const formData = new FormData(e.currentTarget);
              startTransition(() => formAction(formData));
            }}
            className="space-y-4 rounded-row border border-line bg-surface-2 p-4"
          >
            <PriceFields item={item} />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="primary" size="sm" loading={pending}>
                {pending ? "Enregistrement…" : "Enregistrer"}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
                Annuler
              </Button>
              <Feedback state={state} pending={pending} />
            </div>
          </form>
        </td>
      </tr>
    );
  }

  return (
    <tr className="align-top max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)_auto] max-md:gap-x-4 max-md:gap-y-1.5 max-md:px-5 max-md:py-3.5">
      <td className={cn(cellClass, "pl-5 whitespace-nowrap text-fg-2 lg:pl-6")}>
        <span className="text-small text-muted md:hidden">CFC </span>
        {item.cfc ?? <span className="text-faint">—</span>}
      </td>
      <td className={cn(cellClass, "max-w-md max-md:order-first max-md:col-span-3 max-md:max-w-none")}>
        <p className="line-clamp-2 text-fg">{item.designation}</p>
        {item.notes && <p className="line-clamp-1 text-small text-muted">{item.notes}</p>}
      </td>
      <td className={cn(cellClass, "whitespace-nowrap text-fg-2")}>
        <span className="text-small text-muted md:hidden">Unité </span>
        {item.unit ?? <span className="text-faint">—</span>}
      </td>
      <td className={cn(cellClass, "text-right font-medium whitespace-nowrap text-fg")}>
        {formatAmount(Number(item.unit_price))}
        <span className="text-small font-normal text-muted md:hidden"> CHF</span>
      </td>
      <td className="py-2 pr-5 pl-3 text-right whitespace-nowrap max-md:col-span-3 max-md:p-0 lg:pr-6">
        <div className="flex items-center justify-end gap-1 max-md:-ml-3 max-md:justify-start">
          <Button variant="ghost" size="sm" icon={<Pencil aria-hidden />} onClick={() => setEditing(true)} aria-label={`Modifier « ${label} »`}>
            Modifier
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={<Trash2 aria-hidden />}
            disabled={deleting}
            loading={deleting}
            onClick={() => {
              if (!confirm(`Supprimer « ${item.designation.slice(0, 80)} » de la bibliothèque ?`)) return;
              setDeleteError(null);
              startDelete(async () => {
                const result = await deletePriceItem(item.id);
                if (result.error) setDeleteError(result.error);
              });
            }}
            aria-label={`Supprimer « ${label} »`}
          >
            {deleting ? "Suppression…" : "Supprimer"}
          </Button>
        </div>
        {deleteError && (
          <p role="alert" className="text-small whitespace-normal text-danger">
            {deleteError}
          </p>
        )}
      </td>
    </tr>
  );
}
