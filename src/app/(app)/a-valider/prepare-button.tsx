"use client";

import { PenLine } from "lucide-react";
import type { ButtonSize, ButtonVariant } from "@/components/ui/button";
import { JobButton } from "../job-button";
import { startDraftsBatch } from "../jobs-actions";

/** Lance la rédaction des brouillons de la semaine (tâche de fond, résultat affiché sous le bouton). */
export function PrepareButton({
  variant = "secondary",
  size = "sm",
  align = "end",
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  align?: "start" | "end";
}) {
  return (
    <JobButton
      start={startDraftsBatch}
      label="Préparer les brouillons"
      runningLabel="Rédaction des brouillons…"
      hint="En arrière-plan : une à deux minutes."
      icon={<PenLine aria-hidden />}
      variant={variant}
      size={size}
      align={align}
    />
  );
}
