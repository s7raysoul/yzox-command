import { cn } from "./cn";

/**
 * Panneau de page : fond surface, filet, rayon 16. En-tête facultatif (titre de 19 px, 17 px dans l'espace client ;
 * description, action à droite).
 * flush : contenu collé aux bords (listes de lignes) ; sinon marges intérieures de 20/24 px.
 */
export function Panel({
  title,
  description,
  action,
  flush = false,
  id,
  className,
  children,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  flush?: boolean;
  id?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const hasHeader = Boolean(title || description || action);
  return (
    <section id={id} className={cn("min-w-0 scroll-mt-24 rounded-panel border border-line bg-surface", className)}>
      {hasHeader && (
        <div className={cn("flex flex-wrap justify-between gap-x-4 gap-y-2 px-5 pt-5 lg:px-6", description ? "items-start" : "items-center", flush ? "pb-3" : "pb-0")}>
          <div className="min-w-0">
            {title && <h2 className="font-display text-panel text-fg">{title}</h2>}
            {description && <div className="mt-0.5 text-small text-muted">{description}</div>}
          </div>
          {action && <div className="-my-1.5 flex shrink-0 items-center gap-2">{action}</div>}
        </div>
      )}
      {children != null && <div className={flush ? "pb-2" : "p-5 lg:p-6"}>{children}</div>}
    </section>
  );
}

/** Liste de lignes séparées par un filet, à placer dans un Panel flush. */
export const listClass = "divide-y divide-line";

/** Ligne cliquable d'une liste (lien ou bouton) : pleine largeur, survol discret. */
export const rowClass = "flex min-w-0 items-center gap-4 px-5 py-3.5 transition-colors hover:bg-surface-2 lg:px-6";

/** Lien d'action d'en-tête de panneau (« Voir tout ») : hauteur des commandes (44 px au doigt), 32 px sur ordinateur. */
export const panelLinkClass = "inline-flex h-(--control-h) items-center gap-1 rounded-control px-2 text-small font-medium text-accent hover:bg-accent-soft pointer-fine:lg:h-8";
