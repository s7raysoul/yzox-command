import { cn } from "./cn";

// Champs : 40 px de haut, rayon 10, texte 16 px au téléphone (pas de zoom iOS), 15 px sur ordinateur.
const control =
  "block w-full rounded-control border border-line-strong bg-surface text-base text-fg transition-colors placeholder:text-faint " +
  "hover:border-faint focus:border-accent focus:outline-none focus:ring-[3px] focus:ring-accent/25 focus-visible:outline-none " +
  "disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger lg:text-[15px]";

/** Champ texte, e-mail, nombre, date… */
export const inputClass = cn(control, "h-10 px-3");

/** Liste déroulante (flèche dessinée, même hauteur que les champs). */
export const selectClass = cn(
  control,
  "h-10 appearance-none bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%23858a91' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E\")] bg-[length:16px] bg-[position:right_12px_center] bg-no-repeat pr-9 pl-3",
);

/** Zone de texte sur plusieurs lignes. */
export const textareaClass = cn(control, "min-h-24 px-3 py-2.5 leading-relaxed");

/** Champ fichier natif : bouton « Choisir un fichier » à l'allure d'un bouton secondaire. */
export const fileClass =
  "block w-full min-w-0 text-small text-fg-2 file:mr-3 file:h-10 file:cursor-pointer file:rounded-control file:border file:border-line-strong " +
  "file:bg-surface file:px-3 file:text-small file:font-medium file:text-fg hover:file:bg-surface-2 disabled:opacity-60";

/** Case à cocher ou bouton radio. */
export const checkClass = "size-4 shrink-0 accent-[var(--accent)]";

/** Libellé de champ seul (quand Field ne convient pas). */
export const labelClass = "block text-small font-medium text-fg-2";

/**
 * Champ de formulaire : libellé, contrôle (enfant), aide et erreur.
 * Le libellé enveloppe le contrôle : pas besoin d'id.
 */
export function Field({
  label,
  hint,
  error,
  optional = false,
  className,
  children,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  optional?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <label className="block">
        <span className={labelClass}>
          {label}
          {optional && <span className="font-normal text-muted"> (facultatif)</span>}
        </span>
        <span className="mt-1.5 block">{children}</span>
      </label>
      {hint && !error && <p className="mt-1.5 text-small text-muted">{hint}</p>}
      {error && (
        <p role="alert" className="mt-1.5 text-small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/** Message d'erreur ou d'information sous un formulaire. */
export function FormMessage({ tone = "danger", children, className }: { tone?: "danger" | "success" | "warning"; children: React.ReactNode; className?: string }) {
  const tones = { danger: "bg-danger-soft text-danger", success: "bg-success-soft text-success", warning: "bg-warning-soft text-warning" };
  return (
    <p role={tone === "success" ? "status" : "alert"} className={cn("rounded-control px-3 py-2.5 text-small", tones[tone], className)}>
      {children}
    </p>
  );
}
