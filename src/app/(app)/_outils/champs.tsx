import { Check, ChevronDown } from "lucide-react";
import { useId } from "react";
import { cn } from "@/kit/cn";

// Champs des outils (lot 7b) qui manquent au kit, dans son allure : case à cocher en pastille (les métiers, les cantons), case
// sur une ligne avec sa phrase (« Entreprise active »), liste déroulante. Vraies cases et vrai <select> : le formulaire les
// envoie tel quel aux actions serveur existantes, sans script.

/** Pastille à cocher de 48 px : grise, puis verte cochée avec ✓. Le texte peut passer à la ligne, jamais déborder. */
export function CasePastille({ label, detail, className, ...props }: { label: React.ReactNode; detail?: React.ReactNode; className?: string } & Omit<React.ComponentProps<"input">, "type" | "className">) {
  return (
    <label
      className={cn(
        "group/case relative inline-flex min-h-12 max-w-full cursor-pointer items-center gap-2 rounded-full bg-carte-2 py-2 pr-4 pl-2.5 text-left text-[15px] leading-tight font-semibold text-encre transition-colors select-none hover:bg-filet",
        "has-checked:bg-action-douce has-checked:text-action-texte has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus",
        "has-disabled:cursor-not-allowed has-disabled:opacity-60",
        className,
      )}
    >
      <input type="checkbox" className="peer sr-only" {...props} />
      <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-carte text-transparent transition-colors peer-checked:bg-action peer-checked:text-sur-action">
        <Check className="size-4 stroke-[3]" />
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {label}
        {detail && <span className="ml-1.5 font-medium text-encre-2 group-has-checked/case:text-action-texte">{detail}</span>}
      </span>
    </label>
  );
}

/** Case sur une ligne : la case à gauche, le libellé en gras et sa phrase dessous ; toute la ligne se touche (56 px). */
export function CaseLigne({ label, aide, className, ...props }: { label: string; aide?: React.ReactNode; className?: string } & Omit<React.ComponentProps<"input">, "type" | "className">) {
  const id = useId();
  return (
    <label className={cn("flex min-h-14 cursor-pointer items-start gap-3.5 rounded-champ px-1 py-2 has-disabled:cursor-not-allowed", className)}>
      <input type="checkbox" aria-describedby={aide ? `${id}-aide` : undefined} className="peer sr-only" {...props} />
      <span
        aria-hidden
        className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-[8px] border-2 border-filet-fort bg-carte text-transparent transition-colors peer-checked:border-action peer-checked:bg-action peer-checked:text-sur-action peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-disabled:opacity-60"
      >
        <Check className="size-4 stroke-[3]" />
      </span>
      <span className="min-w-0">
        <span className="block text-courant font-semibold text-encre">{label}</span>
        {aide && (
          <span id={`${id}-aide`} className="mt-0.5 block text-second text-encre-2">
            {aide}
          </span>
        )}
      </span>
    </label>
  );
}

/** Liste déroulante v4 : libellé au-dessus, boîte de 52 px à bord de 2 px, flèche à droite, texte à 17 px. */
export function Choix({ label, aide, className, children, id: idDonne, ...props }: { label: string; aide?: React.ReactNode; className?: string; children: React.ReactNode } & Omit<React.ComponentProps<"select">, "className">) {
  const auto = useId();
  const id = idDonne ?? auto;
  return (
    <div className={cn("block", className)}>
      <label htmlFor={id} className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
        {label}
      </label>
      <span className="relative block">
        <select
          id={id}
          aria-describedby={aide ? `${id}-aide` : undefined}
          className="min-h-13 w-full appearance-none rounded-champ border-2 border-filet-fort bg-carte py-2 pr-11 pl-4 text-[17px] text-encre transition-colors focus:border-encre focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          {...props}
        >
          {children}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-4 size-5 -translate-y-1/2 stroke-2 text-encre-2" />
      </span>
      {aide && (
        <p id={`${id}-aide`} className="mx-1 mt-1.5 text-second text-encre-2">
          {aide}
        </p>
      )}
    </div>
  );
}

/** Petit titre qui range des champs dans une carte (« Gros œuvre »), comme SousTitreGroupe, mais pour un <fieldset>. */
export function Legende({ children, className }: { children: React.ReactNode; className?: string }) {
  return <legend className={cn("mb-2 px-1 text-second font-bold text-encre-2", className)}>{children}</legend>;
}
