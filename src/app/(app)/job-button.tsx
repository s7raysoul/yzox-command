"use client";

import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import type { JobStart } from "./jobs-actions";
import { useJob } from "./use-job";

/**
 * Bouton qui lance une tâche de fond (collecte, brouillons, relances…) et affiche son résultat dessous.
 * start : action serveur de jobs-actions.ts. hint : phrase affichée pendant la tâche.
 */
export function JobButton({
  start,
  label,
  runningLabel,
  hint,
  variant = "primary",
  size = "md",
  icon,
  align = "start",
  className,
}: {
  start: () => Promise<JobStart>;
  label: string;
  runningLabel: string;
  hint?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: React.ReactNode;
  /** Alignement du message sous le bouton (end : en-tête de page, à droite sur ordinateur). */
  align?: "start" | "end";
  className?: string;
}) {
  const { run, running, message, error } = useJob();
  const note = running ? hint : (error ?? message);

  return (
    <div className={cn("flex min-w-0 flex-col gap-2", "items-start", align === "end" && "lg:items-end", className)}>
      <Button variant={variant} size={size} icon={icon} loading={running} onClick={() => run(start)} className={cn(variant === "primary" && "max-sm:w-full")}>
        {running ? runningLabel : label}
      </Button>
      {note && (
        <p
          role={!running && error ? "alert" : "status"}
          className={cn("max-w-sm text-small", align === "end" && "lg:text-right", running ? "text-muted" : error ? "text-danger" : "text-success")}
        >
          {note}
        </p>
      )}
    </div>
  );
}
