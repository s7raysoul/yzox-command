"use client";

import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { startDraft } from "../../../jobs-actions";
import { useJob } from "../../../use-job";

const ALIGN = {
  start: "items-start",
  end: "items-start sm:items-end sm:text-right",
  center: "items-center text-center",
} as const;

/** Rédaction d'un brouillon par l'IA (tâche de fond), puis ouverture du brouillon. */
export function GenerateButton({
  projectId,
  companyId,
  label,
  confirmMessage,
  variant = "primary",
  size = "md",
  align = "start",
  className,
}: {
  projectId: string;
  companyId: string;
  label: string;
  confirmMessage?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Alignement du bouton et du message : end = à droite dès 640 px (ligne de liste), center = état vide. */
  align?: "start" | "end" | "center";
  className?: string;
}) {
  const router = useRouter();
  const { run, running, error } = useJob(() => router.push(`/projets/${projectId}/offre/${companyId}`));

  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", ALIGN[align], className)}>
      <Button
        variant={variant}
        size={size}
        icon={<Sparkles aria-hidden />}
        loading={running}
        onClick={() => {
          if (confirmMessage && !confirm(confirmMessage)) return;
          run(() => startDraft(projectId, companyId));
        }}
      >
        {running ? "Rédaction par l'IA…" : label}
      </Button>
      {running && (
        <p role="status" className="text-small text-muted">
          Environ une minute.
        </p>
      )}
      {error && (
        <p role="alert" className="max-w-xs text-small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
