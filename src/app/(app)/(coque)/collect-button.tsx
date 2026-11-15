"use client";

import { RefreshCw } from "lucide-react";
import type { ButtonSize, ButtonVariant } from "@/components/ui/button";
import { JobButton } from "./job-button";
import { startCollect } from "./jobs-actions";

/** Lance la collecte à la demande (elle tourne déjà chaque matin) : bouton secondaire par défaut. */
export function CollectButton({
  variant = "secondary",
  size = "md",
  align = "end",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  align?: "start" | "end";
  className?: string;
}) {
  return (
    <JobButton
      start={startCollect}
      label="Lancer la collecte"
      runningLabel="Collecte en cours…"
      hint="Collecte puis analyse IA, en arrière-plan : quelques minutes."
      icon={<RefreshCw aria-hidden />}
      variant={variant}
      size={size}
      align={align}
      className={className}
    />
  );
}
