import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { headerActionsClass, headerTitleClass } from "@/components/ui/page-cartouche";

/**
 * En-tête commun des pages sans cartouche : lien de retour facultatif, titre, une phrase de description, actions.
 * Actions sur une seule rangée, à droite dès 1024 px (sous le titre quand il n'a plus la place) ; au téléphone, deux colonnes
 * (une action seule prend toute la largeur).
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
    <header className="flex flex-col gap-4 lg:flex-row lg:flex-wrap lg:items-start lg:justify-between lg:gap-x-8">
      {/* Sur ordinateur, les actions restent à droite, sur une rangée : à côté du titre s'il garde 28rem, sinon dessous. */}
      <div className={headerTitleClass}>
        {back && (
          <Link
            href={back.href}
            className="-ml-1.5 mb-2 inline-flex h-(--control-h) items-center gap-1 rounded-control pr-2 pl-0.5 text-small font-medium text-muted transition-colors hover:text-fg pointer-fine:lg:h-8"
          >
            <ChevronLeft aria-hidden />
            {back.label}
          </Link>
        )}
        <h1 className="font-display text-page-m text-fg lg:text-page">{title}</h1>
        {description && <div className="mt-1.5 max-w-[68ch] text-body text-muted">{description}</div>}
      </div>
      {buttons && <div className={headerActionsClass}>{buttons}</div>}
    </header>
  );
}
