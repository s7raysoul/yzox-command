import Image from "next/image";
import Link from "next/link";
import logo from "./brand-logo.png";
import { cn } from "./cn";

/** Logo de l'application (carré arrondi aux coins transparents). Réservé à l'application : les devis portent le logo de l'entreprise. */
export function BrandMark({ className }: { className?: string }) {
  return <Image src={logo} alt="" aria-hidden className={cn("size-7 shrink-0", className)} />;
}

/**
 * Marque et nom « Yzox Command » ; lien vers l'accueil sauf href={null}. tone="on-ink" : nom en blanc, « Command » à 70 %,
 * pour la bande d'encre fixe de la connexion (bg-bande-connexion, foncée dans les deux modes).
 */
export function Brand({
  href = "/",
  size = "md",
  tone = "default",
  className,
}: {
  href?: string | null;
  size?: "md" | "lg";
  tone?: "default" | "on-ink";
  className?: string;
}) {
  const onInk = tone === "on-ink";
  const content = (
    <>
      <BrandMark className={size === "lg" ? "size-12" : "size-7"} />
      <span className={cn("font-display tracking-tight", onInk ? "text-white" : "text-fg", size === "lg" ? "text-[26px]" : "text-[17px]")}>
        Yzox <span className={cn("font-medium", onInk ? "text-white/70" : "text-muted")}>Command</span>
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
