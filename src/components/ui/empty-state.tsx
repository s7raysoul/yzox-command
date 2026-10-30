import { cn } from "./cn";

/** État vide : icône dans un cercle doux, titre, une phrase qui dit quoi faire, action facultative. */
export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 py-10 text-center", className)}>
      {icon && <span className="mb-4 grid size-12 place-items-center rounded-full bg-surface-2 text-muted [&_.lucide]:size-[22px]">{icon}</span>}
      <p className="font-display text-section text-fg">{title}</p>
      {children && <p className="mt-1 max-w-md text-body text-muted">{children}</p>}
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
