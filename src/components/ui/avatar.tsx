import { cn } from "./cn";

/** Initiales d'un nom (« Jean Dupont » → « JD », « dev » → « D »). */
export function initials(name: string) {
  const parts = name.replace(/[@._-]+/g, " ").trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 1);
  return letters.toUpperCase();
}

/** Avatar à initiales (pas de photo). */
export function Avatar({ name, size = "md", className }: { name: string; size?: "sm" | "md"; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-accent-soft font-semibold text-accent select-none",
        size === "sm" ? "size-7 text-micro" : "size-8 text-small",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
