import { ChevronLeft } from "lucide-react";
import Link from "next/link";

/**
 * En-tête commun des pages : lien de retour facultatif, titre, une phrase de description, actions.
 * Actions à droite sur ordinateur ; dessous et en pleine largeur au téléphone.
 * description : texte ou éléments en ligne, Meta compris (rendue dans un <div>). children : ancien emplacement des actions.
 */
export function PageHeader({
  title,
  description,
  actions,
  back,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
  children?: React.ReactNode;
}) {
  const buttons = actions ?? children;
  return (
    <header className="flex flex-col gap-4 lg:flex-row lg:flex-nowrap lg:items-start lg:justify-between lg:gap-x-8">
      {/* Sur ordinateur, les actions restent toujours en haut à droite (empilées s'il y en a plusieurs), quelle que soit la longueur du titre. */}
      <div className="min-w-0 lg:flex-1">
        {back && (
          <Link
            href={back.href}
            className="-ml-1.5 mb-2 inline-flex h-10 items-center gap-1 rounded-control pr-2 pl-0.5 text-small font-medium text-muted transition-colors hover:text-fg pointer-fine:lg:h-8"
          >
            <ChevronLeft aria-hidden />
            {back.label}
          </Link>
        )}
        <h1 className="font-display text-page-sm text-fg lg:text-page">{title}</h1>
        {description && <div className="mt-1.5 max-w-[68ch] text-body text-muted">{description}</div>}
      </div>
      {buttons && (
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:max-w-[50%] lg:shrink-0 lg:flex-col lg:flex-nowrap lg:items-end max-sm:[&>a]:w-full max-sm:[&>button]:w-full">
          {buttons}
        </div>
      )}
    </header>
  );
}
