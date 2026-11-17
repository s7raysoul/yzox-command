import { CircleAlert, Search } from "lucide-react";
import { useId } from "react";
import { cn } from "./cn";

// Champs v4 : libellé au-dessus (14 px), boîte de 52 px à bord de 2 px, texte à 17 px (pas de zoom automatique sur iPhone).
// Le bord passe à l'encre quand on écrit dedans ; une erreur le passe en rouge et dit dessous quoi corriger.

const BOITE =
  "w-full rounded-champ border-2 bg-carte px-4 text-[17px] text-encre placeholder:text-encre-3 transition-colors focus:border-encre focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60";

type ChampProps = {
  label: string;
  /** Phrase d'aide sous le champ. */
  aide?: React.ReactNode;
  /** Ce qui ne va pas, et comment corriger. */
  erreur?: string | null;
  className?: string;
} & Omit<React.ComponentProps<"input">, "className">;

/** Champ d'une ligne. */
export function Champ({ label, aide, erreur, className, id: idDonne, ...props }: ChampProps) {
  const auto = useId();
  const id = idDonne ?? auto;
  const decrit = [aide ? `${id}-aide` : null, erreur ? `${id}-erreur` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("block", className)}>
      <label htmlFor={id} className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={erreur ? true : undefined}
        aria-describedby={decrit}
        className={cn(BOITE, "min-h-13", erreur ? "border-erreur" : "border-filet-fort")}
        {...props}
      />
      {aide && (
        <p id={`${id}-aide`} className="mx-1 mt-1.5 text-second text-encre-2">
          {aide}
        </p>
      )}
      {erreur && (
        <p id={`${id}-erreur`} className="mx-1 mt-1.5 flex items-start gap-1.5 text-second font-semibold text-erreur">
          <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
          {erreur}
        </p>
      )}
    </div>
  );
}

/**
 * Assez de lignes pour lire un texte entier sans défiler dans le champ (une lettre, une relance) : sur téléphone, une ligne
 * remise en fin de texte (« Remettre le lien ») restait cachée sous le bord du champ.
 */
export const lignesPourLire = (t: string) => Math.min(28, Math.max(5, t.split("\n").length + Math.ceil(t.length / 46)));

/** Zone de texte sur plusieurs lignes (message, note), même bord que Champ. */
export function ZoneTexte({
  label,
  aide,
  erreur,
  className,
  id: idDonne,
  ...props
}: { label: string; aide?: React.ReactNode; erreur?: string | null; className?: string } & Omit<React.ComponentProps<"textarea">, "className">) {
  const auto = useId();
  const id = idDonne ?? auto;
  const decrit = [aide ? `${id}-aide` : null, erreur ? `${id}-erreur` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("block", className)}>
      <label htmlFor={id} className="mx-1 mb-1.5 block text-second font-semibold text-encre-2">
        {label}
      </label>
      <textarea
        id={id}
        aria-invalid={erreur ? true : undefined}
        aria-describedby={decrit}
        className={cn(BOITE, "min-h-32 py-3 leading-normal", erreur ? "border-erreur" : "border-filet-fort")}
        {...props}
      />
      {aide && (
        <p id={`${id}-aide`} className="mx-1 mt-1.5 text-second text-encre-2">
          {aide}
        </p>
      )}
      {erreur && (
        <p id={`${id}-erreur`} className="mx-1 mt-1.5 flex items-start gap-1.5 text-second font-semibold text-erreur">
          <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
          {erreur}
        </p>
      )}
    </div>
  );
}

const RECHERCHE =
  "flex min-h-13 items-center gap-2.5 rounded-full bg-carte px-[18px] text-[17px] shadow-carte transition-shadow has-[input:focus-visible]:shadow-[inset_0_0_0_2px_var(--encre)] [&>svg]:size-[22px] [&>svg]:shrink-0 [&>svg]:stroke-2 [&>svg]:text-encre-2";

/** Champ de recherche en pilule, loupe à gauche. label : nom lu (le champ n'a pas d'étiquette visible). */
export function ChampRecherche({ label, className, ...props }: { label: string; className?: string } & Omit<React.ComponentProps<"input">, "className" | "type">) {
  return (
    <label className={cn(RECHERCHE, "w-full", className)}>
      <Search aria-hidden />
      <input type="search" aria-label={label} className="min-h-12 min-w-0 flex-1 bg-transparent text-encre placeholder:text-encre-2 focus-visible:outline-none" {...props} />
    </label>
  );
}

/** Même allure que ChampRecherche, pour un bouton qui ouvre la recherche (la palette) au lieu de chercher sur place.
 *  Sa largeur vient de className (w-full, w-[340px]…). */
export function rechercheClass(className?: string) {
  return cn(RECHERCHE, "cursor-text text-left text-encre-2 hover:bg-carte focus-visible:shadow-[inset_0_0_0_2px_var(--encre)]", className);
}
