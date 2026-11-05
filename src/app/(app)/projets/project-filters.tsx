"use client";

import { SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Field, selectClass } from "@/components/ui/field";

type Option = { value: string; label: string };

export type ProjectFilterValues = { entreprise: string; type: string; canton: string };

/**
 * Filtres de Projets au téléphone et sur tablette (sur le modèle de la Carte) : un bouton « Filtres » (nombre de filtres
 * actifs) ouvre une feuille avec trois listes. La vue, l'état du registre, la commune et la recherche (kept) sont gardés ; la
 * liste repart des 30 premières lignes. Les valeurs vides ne sont pas mises dans l'adresse.
 */
export function ProjectFilters({
  values,
  kept,
  activeCount,
  companies,
  kinds,
  cantons,
}: {
  values: ProjectFilterValues;
  kept: [string, string][];
  activeCount: number;
  companies: Option[];
  kinds: Option[];
  cantons: Option[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  function apply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const params = new URLSearchParams();
    // Même ordre que l'adresse écrite par la page : vue, état, filtres, commune, recherche.
    for (const head of ["vue", "etat"]) {
      const pair = kept.find(([key]) => key === head);
      if (pair) params.set(...pair);
    }
    for (const key of ["entreprise", "type", "canton"] as const) {
      const value = String(data.get(key) ?? "");
      if (value) params.set(key, value);
    }
    for (const [key, value] of kept) if (key !== "vue" && key !== "etat") params.set(key, value);
    const query = params.toString();
    setOpen(false);
    router.push(query ? `/projets?${query}` : "/projets", { scroll: false });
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
      <Sheet open={open} onClose={() => setOpen(false)} title="Filtres des projets">
        {/* Clé : les listes reprennent les filtres de l'adresse après chaque navigation. */}
        <form key={`${values.entreprise}-${values.type}-${values.canton}`} onSubmit={apply} className="min-h-0 space-y-4 overflow-y-auto px-5 pt-3 pb-5">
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
          <Button type="submit" variant="primary" className="w-full">
            Afficher les projets
          </Button>
        </form>
      </Sheet>
    </>
  );
}

/**
 * Après « Afficher 30 de plus » (lien `?n=60#projet-31`, sans défilement), le focus va au titre de la première ligne nouvelle,
 * sans faire bouger la page : elle a pris la place du bouton. Rien au retour d'une fiche (adresse sans `#projet-`). La ligne
 * peut être dans le panneau d'un visa du jour (registre) : son premier lien est son titre.
 */
export function MoreRowsFocus({ n }: { n: number }) {
  useEffect(() => {
    const match = /^#projet-(\d+)$/.exec(window.location.hash);
    if (!match) return;
    document.querySelector<HTMLElement>(`#projet-${match[1]} a`)?.focus({ preventScroll: true });
  }, [n]);
  return null;
}
