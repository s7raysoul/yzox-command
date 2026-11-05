import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { cn } from "./cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

// Bouton principal à l'encre dans les deux modes (dans l'espace client, l'encre de l'entreprise) ; l'accent reste aux liens.
// Le bord du secondaire et du danger suit --trait-champ (2 px en Soleil, 1 px figé dans l'espace client). « Supprimer » n'est
// ni une erreur ni « à vous » : contour d'encre, l'icône de l'appelant dit le geste. Le vert est le passé, jamais un bouton.
const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-ink text-on-ink hover:bg-ink-hover",
  secondary: "border-[length:var(--trait-champ)] border-line-strong bg-surface text-fg hover:border-faint hover:bg-surface-2",
  ghost: "text-fg-2 hover:bg-surface-2 hover:text-fg",
  danger: "border-[length:var(--trait-champ)] border-fg bg-surface text-fg hover:bg-surface-2",
};

// Hauteurs (jetons de globals.css) : 40 px à la souris ; au doigt, 44 px et 48 px pour le bouton principal moyen. La petite
// taille redescend à 32 px sur ordinateur ; la grande fait 48 px partout.
const SIZES: Record<ButtonSize, { height: string; primary?: string; rest: string }> = {
  sm: { height: "h-(--control-h) pointer-fine:lg:h-8", rest: "px-3 text-small" },
  md: { height: "h-(--control-h)", primary: "h-(--control-h-primary)", rest: "px-4 text-[15px]" },
  lg: { height: "h-12", rest: "px-5 text-body" },
};

// Classe de hauteur posée par l'appelant (« h-12 », « max-sm:h-12 », « h-full » ; pas « min-h-11 ») : cn ne fusionne pas les
// classes, et entre deux hauteurs la gagnante dépendrait de leur ordre dans la feuille générée.
const FIXED_HEIGHT_RE = /(?:^|\s)(?:[\w-]+:)*h-/;

/** Classes d'un bouton, pour un élément qui doit en avoir l'air (lien externe, label de fichier). */
export function buttonClass({ variant = "secondary", size = "md", className }: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  const sizing = SIZES[size];
  const height = className && FIXED_HEIGHT_RE.test(className) ? null : variant === "primary" ? (sizing.primary ?? sizing.height) : sizing.height;
  return cn(
    "inline-flex shrink-0 select-none items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap transition-colors",
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    VARIANTS[variant],
    height,
    sizing.rest,
    className,
  );
}

type ButtonOwnProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Icône lucide placée avant le texte (remplacée par la roue pendant le chargement). */
  icon?: React.ReactNode;
  /** Action en cours : roue, aria-busy, bouton désactivé. */
  loading?: boolean;
};

/** Bouton : primary (action principale, une par zone, à l'encre), secondary, ghost, danger (contour d'encre) ; tailles sm, md, lg (48 px). */
export function Button({
  variant,
  size,
  icon,
  loading = false,
  className,
  children,
  disabled,
  type = "button",
  ...props
}: React.ComponentProps<"button"> & ButtonOwnProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass({ variant, size, className })}
      {...props}
    >
      {loading ? <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden /> : icon}
      {children}
    </button>
  );
}

/** Lien interne qui a l'air d'un bouton (navigation vers une page). */
export function ButtonLink({ variant, size, icon, className, children, ...props }: React.ComponentProps<typeof Link> & Omit<ButtonOwnProps, "loading">) {
  return (
    <Link className={buttonClass({ variant, size, className })} {...props}>
      {icon}
      {children}
    </Link>
  );
}
