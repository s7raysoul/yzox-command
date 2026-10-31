"use client";

import { useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, FormMessage, inputClass } from "@/components/ui/field";
import { formatAmount, formatPercent, formatQuantity, indexPrice, parsePercent } from "@/estimates/numbers";
import { indexPriceItems } from "./actions";

/** Variation en pour cent de toute la bibliothèque, avec un aperçu sur le premier prix et une confirmation. */
export function IndexForm({
  companyId,
  count,
  first,
}: {
  companyId: string;
  count: number;
  first: { designation: string; unit_price: number } | null;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const parsed = value.trim() ? parsePercent(value) : null;
  const percent = parsed && "value" in parsed ? parsed.value : null;
  const items = count === 1 ? "le prix" : `les ${formatQuantity(count)} prix`;
  const concerned = count === 1 ? "1 prix concerné" : `${formatQuantity(count)} prix concernés`;
  // Désignation raccourcie : l'aperçu reste sur une ou deux lignes.
  const name = first && first.designation.length > 60 ? `${first.designation.slice(0, 59)}…` : first?.designation;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const checked = parsePercent(value);
    if ("error" in checked) return setError(checked.error);
    const verb = checked.value > 0 ? "Augmenter" : "Baisser";
    if (!confirm(`${verb} ${items} de ${formatQuantity(Math.abs(checked.value))} % ? Les prix sont arrondis au centime.`)) return;

    startTransition(async () => {
      const result = await indexPriceItems(companyId, value).catch(() => ({ error: "Mise à jour impossible : réessayez.", message: undefined }));
      if (result.error) return setError(result.error);
      // Champ vidé : un second clic n'applique pas la même variation deux fois par mégarde.
      setValue("");
      form.current?.reset();
      setMessage(result.message ?? "Prix mis à jour.");
    });
  }

  return (
    <form ref={form} onSubmit={submit} className="max-w-2xl space-y-5">
      <Field
        label="Variation (%)"
        hint="Par exemple l'évolution annuelle de l'indice suisse des prix de la construction (OFS) pour votre région."
      >
        {/* Clavier texte (pas inputMode decimal) : le clavier décimal des téléphones n'a pas de signe moins. */}
        <input
          name="percent"
          required
          maxLength={10}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="2.5"
          autoComplete="off"
          className={cn(inputClass, "tabular-nums sm:max-w-48")}
        />
      </Field>
      <p className="text-small text-muted tabular-nums" aria-live="polite">
        {percent != null && first
          ? `${concerned} (${formatPercent(percent)}). Par exemple « ${name} » : CHF ${formatAmount(first.unit_price)} deviendra CHF ${formatAmount(indexPrice(first.unit_price, percent))}.`
          : `${concerned}.`}
      </p>
      <Button type="submit" loading={pending}>
        {pending ? "Mise à jour…" : "Appliquer"}
      </Button>
      {message && <FormMessage tone="success">{message}</FormMessage>}
      {error && <FormMessage>{error}</FormMessage>}
    </form>
  );
}
