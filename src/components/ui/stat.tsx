import Link from "next/link";
import { formatCount } from "@/estimates/numbers";
import { cn } from "./cn";

/** Grille de chiffres séparés par des filets (pages Statistiques). */
export function StatGrid({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-line bg-line lg:grid-cols-4", className)}>{children}</div>
  );
}

/** Un chiffre : libellé, valeur (chiffres tabulaires ; un nombre écrit par formatCount, « 1'061 »), indication ; href le rend cliquable. */
export function Stat({ label, value, hint, href, className }: { label: React.ReactNode; value: React.ReactNode; hint?: React.ReactNode; href?: string; className?: string }) {
  const body = (
    <>
      <p className="text-small text-muted">{label}</p>
      <p className="mt-1 font-display text-[28px] leading-9 text-fg tabular-nums">{typeof value === "number" ? formatCount(value) : value}</p>
      {hint && <p className="mt-0.5 text-small text-muted">{hint}</p>}
    </>
  );
  const base = cn("block min-w-0 bg-surface p-5", className);
  return href ? (
    <Link href={href} className={cn(base, "transition-colors hover:bg-surface-2")}>
      {body}
    </Link>
  ) : (
    <div className={base}>{body}</div>
  );
}
