import Link from "next/link";
import { cn } from "./cn";

/** Marque « gabarit » : deux perches et la ligne du toit, comme les gabarits posés sur une parcelle mise à l'enquête. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden className={cn("size-6 shrink-0 text-accent", className)}>
      <path d="M3 12.4 12 5l9 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6.5 10.2V21M17.5 7.9V21" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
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
