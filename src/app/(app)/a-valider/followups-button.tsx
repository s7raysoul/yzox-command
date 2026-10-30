"use client";

import { BellRing } from "lucide-react";
import type { ButtonSize, ButtonVariant } from "@/components/ui/button";
import { JobButton } from "../job-button";
import { startFollowUps } from "../jobs-actions";

/** Lance la préparation des relances (tâche de fond, résultat affiché sous le bouton). */
export function FollowUpsButton({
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
      start={startFollowUps}
      label="Préparer les relances"
      runningLabel="Préparation des relances…"
      hint="En arrière-plan : une à deux minutes."
      icon={<BellRing aria-hidden />}
      variant={variant}
      size={size}
      align={align}
    />
  );
}
