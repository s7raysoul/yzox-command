import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { cn } from "./cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "success";
export type ButtonSize = "sm" | "md";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-accent text-on-solid hover:bg-accent-hover",
  secondary: "border border-line-strong bg-surface text-fg hover:border-faint hover:bg-surface-2",
  ghost: "text-fg-2 hover:bg-surface-2 hover:text-fg",
  danger: "bg-danger text-on-solid hover:bg-danger/90",
  success: "bg-success text-on-solid hover:bg-success/90",
};

// Hauteur 40 px au doigt ; la petite taille redescend à 32 px sur ordinateur.
const SIZES: Record<ButtonSize, string> = {
  sm: "h-10 px-3 text-small pointer-fine:lg:h-8",
  md: "h-10 px-4 text-[15px]",
};

/** Classes d'un bouton, pour un élément qui doit en avoir l'air (lien externe, label de fichier). */
export function buttonClass({ variant = "secondary", size = "md", className }: { variant?: ButtonVariant; size?: ButtonSize; className?: string } = {}) {
  return cn(
    "inline-flex shrink-0 select-none items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap transition-colors",
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    VARIANTS[variant],
    SIZES[size],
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

/** Bouton : primary (action principale, une par zone), secondary, ghost, danger, success. */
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
