"use client";

import { startTransition, useActionState, useState } from "react";
import { formatAmount, formatQuantity } from "@/estimates/numbers";
import type { Confidence } from "@/estimates/positions";
import { updateEstimatePrices } from "./estimate-actions";

/** Position allégée envoyée au navigateur (textes raccourcis). */
export type EstimateRow = {
  row: number;
  position: string | null;
  designation: string;
  context: string | null;
  quantity: number;
  unit: string | null;
  itemLabel: string | null;
  unitPrice: number | null;
  total: number | null;
  confidence: Confidence | null;
  note: string | null;
  edited: boolean;
};

const CONFIDENCE: Record<Confidence, { label: string; className: string }> = {
  haute: { label: "Haute", className: "bg-success-soft text-success" },
  moyenne: { label: "Moyenne", className: "bg-accent-soft text-accent" },
  faible: { label: "Faible", className: "bg-warning-soft text-warning" },
};

const inputClass =
  "block w-28 rounded-lg border border-line-strong bg-surface px-2 py-1 text-right text-sm text-fg tabular-nums focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none";

/** Tableau du chiffrage : prix unitaires modifiables, totaux recalculés par le serveur à l'enregistrement. */
export function EstimateTable({
  estimateId,
  updatedAt,
  total,
  rows,
}: {
  estimateId: string;
  updatedAt: string;
  total: number | null;
  rows: EstimateRow[];
}) {
  const [state, formAction, pending] = useActionState(updateEstimatePrices.bind(null, estimateId), null);
  const [onlyMissing, setOnlyMissing] = useState(false);
  const priced = rows.filter((r) => r.unitPrice !== null).length;
  const matched = rows.filter((r) => r.itemLabel !== null).length;
  const missing = rows.length - priced;

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="min-w-0 space-y-3"
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="min-w-0 rounded-xl bg-surface-2 px-4 py-3">
          <p className="text-xs text-muted">Retrouvées dans la bibliothèque</p>
          <p className="text-lg font-semibold tabular-nums">
            {matched} <span className="text-sm font-normal text-muted">sur {rows.length}</span>
          </p>
        </div>
        <div className={`min-w-0 rounded-xl px-4 py-3 ${missing > 0 ? "bg-warning-soft" : "bg-surface-2"}`}>
          <p className="text-xs text-muted">Positions sans prix</p>
          <p className={`text-lg font-semibold tabular-nums ${missing > 0 ? "text-warning" : ""}`}>{missing}</p>
        </div>
        <div className="min-w-0 rounded-xl bg-surface-2 px-4 py-3">
          <p className="text-xs text-muted">Total des positions chiffrées</p>
          <p className="text-lg font-semibold tabular-nums">CHF {formatAmount(total ?? 0)}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm text-fg-2">
          <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} className="size-4 accent-accent" />
          Seulement les positions sans prix
        </label>
        <a
          href={`/api/estimations/${estimateId}/xlsx`}
          className="rounded-lg border border-line-strong px-3 py-1.5 text-sm font-medium hover:bg-surface-2"
        >
          Télécharger en Excel
        </a>
      </div>

      <div className="max-h-[70vh] overflow-auto rounded-xl border border-line">
        <table className="w-full min-w-[56rem] text-sm">
          <thead className="sticky top-0 z-10 bg-surface">
            <tr className="border-b border-line text-left text-xs whitespace-nowrap text-muted">
              <th className="py-2.5 pr-2 pl-3 font-medium">Pos.</th>
              <th className="px-2 py-2.5 font-medium">Désignation</th>
              <th className="px-2 py-2.5 text-right font-medium">Qté</th>
              <th className="px-2 py-2.5 font-medium">Unité</th>
              <th className="px-2 py-2.5 text-right font-medium">Prix unitaire CHF</th>
              <th className="px-2 py-2.5 text-right font-medium">Total CHF</th>
              <th className="py-2.5 pr-3 pl-2 font-medium">Confiance</th>
            </tr>
          </thead>
          {/* Clé = date d'enregistrement : les champs reprennent les valeurs du serveur après chaque enregistrement. */}
          <tbody key={updatedAt} className="divide-y divide-line tabular-nums">
            {rows.map((r, i) => {
              const unpriced = r.unitPrice === null;
              return (
                <tr key={i} className={`align-top ${unpriced ? "bg-warning-soft" : ""} ${onlyMissing && !unpriced ? "hidden" : ""}`}>
                  <td className="py-2 pr-2 pl-3 whitespace-nowrap text-fg-2">{r.position ?? <span className="text-faint">l. {r.row}</span>}</td>
                  <td className="max-w-md min-w-64 px-2 py-2">
                    {r.context && <p className="line-clamp-1 text-xs text-muted">{r.context}</p>}
                    <p className="line-clamp-3">{r.designation}</p>
                    {r.itemLabel && (
                      <p className="mt-0.5 line-clamp-2 text-xs text-muted">
                        Bibliothèque : {r.itemLabel}
                        {r.edited && " · prix modifié"}
                      </p>
                    )}
                    {!r.itemLabel && r.edited && r.unitPrice !== null && <p className="mt-0.5 text-xs text-muted">Prix saisi à la main</p>}
                    {r.note && <p className={`mt-0.5 line-clamp-2 text-xs ${unpriced ? "text-warning" : "text-muted"}`}>{r.note}</p>}
                  </td>
                  <td className="px-2 py-2 text-right whitespace-nowrap">{formatQuantity(r.quantity)}</td>
                  <td className="px-2 py-2 whitespace-nowrap text-fg-2">{r.unit ?? "—"}</td>
                  <td className="px-2 py-1.5 text-right">
                    <input
                      name={`price_${i}`}
                      inputMode="decimal"
                      aria-label={`Prix unitaire, position ${r.position ?? `ligne ${r.row}`}`}
                      defaultValue={r.unitPrice ?? ""}
                      placeholder="à chiffrer"
                      className={`${inputClass} ml-auto`}
                    />
                  </td>
                  <td className="px-2 py-2 text-right whitespace-nowrap">{r.total === null ? <span className="text-faint">—</span> : formatAmount(r.total)}</td>
                  <td className="py-2 pr-3 pl-2 whitespace-nowrap">
                    {r.confidence ? (
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${CONFIDENCE[r.confidence].className}`}>
                        {CONFIDENCE[r.confidence].label}
                      </span>
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
        >
          {pending ? "Enregistrement…" : "Enregistrer les prix"}
        </button>
        {state?.message && !pending && (
          <span role="status" className="text-sm text-success">
            {state.message}
          </span>
        )}
        {state?.error && !pending && (
          <span role="alert" className="text-sm text-danger">
            {state.error}
          </span>
        )}
      </div>
    </form>
  );
}
