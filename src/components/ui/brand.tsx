import Link from "next/link";
import { cn } from "./cn";

/**
 * Marque « gabarit » : les profils posés sur une parcelle mise à l'enquête. Deux perches de hauteurs différentes,
 * chacune avec son bras incliné en tête, reliés par la ligne fine du toit (pas de débord).
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={cn("size-6 shrink-0 text-accent", className)}>
      <path d="M5 21V11.5M19 21V5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M5 11.5 9 9.64M19 5l-4 1.86" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M9 9.64 15 6.86" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

/** Marque et nom « Yzox Command » ; lien vers l'accueil sauf href={null}. */
export function Brand({ href = "/", size = "md", className }: { href?: string | null; size?: "md" | "lg"; className?: string }) {
  const content = (
    <>
      <BrandMark className={size === "lg" ? "size-9" : "size-6"} />
      <span className={cn("font-display tracking-tight text-fg", size === "lg" ? "text-[26px]" : "text-[17px]")}>
        Yzox <span className="font-medium text-muted">Command</span>
      </span>
    </>
  );
  const classes = cn("inline-flex shrink-0 items-center gap-2", size === "lg" && "gap-3", className);
  return href ? (
    <Link href={href} className={cn(classes, "rounded-control")} aria-label="Yzox Command, accueil">
      {content}
    </Link>
  ) : (
    <span className={classes}>{content}</span>
  );
}
