import { Check } from "lucide-react";
import { cn } from "./cn";
import { noticeGlyphe } from "./notice";

// Champs : 40 px de haut à la souris, 44 px au doigt (--control-h), rayon 10, texte 16 px au téléphone (pas de zoom iOS), 15 px sur ordinateur.
// Bord au trait des champs (--trait-champ) : 2 px en Soleil, 1 px ailleurs et toujours dans l'espace client.
const control =
  "block w-full rounded-control border-[length:var(--trait-champ)] border-line-strong bg-surface text-base text-fg transition-colors placeholder:text-muted " +
  "hover:border-faint focus:border-accent focus:outline-none focus:ring-[3px] focus:ring-accent/25 focus-visible:outline-none " +
  "disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger lg:text-[15px]";

/** Champ texte, e-mail, nombre, date… */
export const inputClass = cn(control, "h-(--control-h) px-3");

/** Liste déroulante (flèche dessinée, même hauteur que les champs). La flèche est l'utilitaire select-chevron de globals.css :
 *  une URL de données écrite ici, avec ses espaces, se couperait en plusieurs classes que Tailwind ne générerait pas. */
export const selectClass = cn(
  control,
  "h-(--control-h) appearance-none select-chevron bg-[length:16px] bg-[position:right_12px_center] bg-no-repeat pr-9 pl-3",
);

/** Zone de texte sur plusieurs lignes. */
export const textareaClass = cn(control, "min-h-24 px-3 py-2.5 leading-relaxed");

/** Champ fichier natif : bouton « Choisir un fichier » à l'allure d'un bouton secondaire. */
export const fileClass =
  "block w-full min-w-0 text-small text-fg-2 file:mr-3 file:h-(--control-h) file:cursor-pointer file:rounded-control file:border-[length:var(--trait-champ)] file:border-line-strong " +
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

// Mêmes classes et glyphes que Notice : barrage de l'erreur, coche de la réussite, triangle « à vérifier » dans un cadre tireté.
const MESSAGE_TONES = {
  danger: "border-l-4 border-danger bg-surface text-danger ring-1 ring-inset ring-line",
  success: "bg-success-soft text-success",
  warning: "border border-dashed border-accent bg-warning-soft text-warning",
};

/** Message d'erreur ou d'information sous un formulaire. */
export function FormMessage({ tone = "danger", children, className }: { tone?: "danger" | "success" | "warning"; children: React.ReactNode; className?: string }) {
  return (
    <p
      role={tone === "success" ? "status" : "alert"}
      className={cn("flex items-start gap-2.5 rounded-control px-3 py-2.5 text-small [&_.lucide]:mt-px [&_.lucide]:size-4", MESSAGE_TONES[tone], className)}
    >
      {noticeGlyphe(tone, <Check aria-hidden />)}
      <span className="min-w-0">{children}</span>
    </p>
  );
}
