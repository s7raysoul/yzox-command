"use client";

import { SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Field, selectClass } from "@/components/ui/field";

type Option = { value: string; label: string };

export type MapFilterValues = { entreprise: string; type: string; canton: string; periode: string; tous: boolean };

/**
 * Filtres de la carte au téléphone et sur tablette : un bouton « Filtres » (nombre de filtres actifs) ouvre une feuille
 * avec quatre listes. Les valeurs vides et la période par défaut ne sont pas mises dans l'adresse.
 */
export function MapFilters({
  values,
  activeCount,
  defaultPeriod,
  companies,
  kinds,
  cantons,
  periods,
}: {
  values: MapFilterValues;
  activeCount: number;
  defaultPeriod: string;
  companies: Option[];
  kinds: Option[];
  cantons: Option[];
  periods: Option[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  function apply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const params = new URLSearchParams();
    const entreprise = String(data.get("entreprise") ?? "");
    if (entreprise) params.set("entreprise", entreprise);
    // « Possibles » : réglage propre à une entreprise, gardé seulement si elle reste choisie.
    if (entreprise && values.tous) params.set("tous", "1");
    for (const key of ["type", "canton"] as const) {
      const value = String(data.get(key) ?? "");
      if (value) params.set(key, value);
    }
    const periode = String(data.get("periode") ?? "");
    if (periode && periode !== defaultPeriod) params.set("periode", periode);
    const query = params.toString();
    setOpen(false);
    router.push(query ? `/carte?${query}` : "/carte", { scroll: false });
  }

  return (
    <>
      <Button icon={<SlidersHorizontal aria-hidden />} onClick={() => setOpen(true)} aria-haspopup="dialog">
        Filtres
        {activeCount > 0 && (
          <span className="inline-grid h-5 min-w-5 place-items-center rounded-full bg-accent-soft px-1.5 text-micro text-accent tabular-nums">
            {activeCount}
            <span className="sr-only"> actif{activeCount > 1 ? "s" : ""}</span>
          </span>
        )}
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Filtres de la carte">
        {/* Clé : les listes reprennent les filtres de l'adresse après chaque navigation. */}
        <form key={`${values.entreprise}-${values.type}-${values.canton}-${values.periode}`} onSubmit={apply} className="min-h-0 space-y-4 overflow-y-auto px-5 pt-3 pb-5">
          <Field label="Entreprise">
            <select name="entreprise" defaultValue={values.entreprise} className={selectClass}>
              <option value="">Toutes les entreprises</option>
              {companies.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Type">
            <select name="type" defaultValue={values.type} className={selectClass}>
              <option value="">Tous les types</option>
              {kinds.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Canton">
            <select name="canton" defaultValue={values.canton} className={selectClass}>
              <option value="">Tous les cantons</option>
              {cantons.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Publiés depuis">
            <select name="periode" defaultValue={values.periode} className={selectClass}>
              {periods.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" variant="primary" className="w-full">
            Afficher les projets
          </Button>
        </form>
      </Sheet>
    </>
  );
}
