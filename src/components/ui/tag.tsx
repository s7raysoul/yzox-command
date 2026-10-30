import { cn } from "./cn";

export const PROJECT_KIND_LABELS: Record<string, string> = { enquete: "Mise à l'enquête", appel_offres: "Appel d'offres" };

/** Type de projet (« Mise à l'enquête », « Appel d'offres ») : étiquette neutre à filet. */
export function Tag({ kind, children, className }: { kind?: string; children?: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-[6px] border border-line-strong px-2 text-micro font-medium whitespace-nowrap text-fg-2",
        className,
      )}
    >
      {children ?? (kind ? PROJECT_KIND_LABELS[kind] ?? kind : null)}
    </span>
  );
}
