import { Mail, Phone } from "lucide-react";
import { ButtonLink, buttonClass, type ButtonSize, type ButtonVariant } from "@/components/ui/button";
import type { GesteAction } from "@/today/types";

/**
 * Bouton d'une chose à faire : lien de l'application, ou lien tel: et mailto: qui ouvrent le téléphone et la messagerie
 * du patron (rien ne part de l'application). pouce : dans la barre du pouce, le libellé se coupe avec « … » (titre complet
 * en info-bulle) pour que deux boutons tiennent à 375 px.
 */
export function GesteButton({
  action,
  variant,
  size,
  pouce = false,
  className,
}: {
  action: GesteAction;
  variant: ButtonVariant;
  size?: ButtonSize;
  pouce?: boolean;
  className?: string;
}) {
  const label = pouce ? <span className="truncate">{action.label}</span> : action.label;
  const title = pouce ? action.label : undefined;
  if (action.kind === "tel" || action.kind === "mailto") {
    return (
      <a href={action.href} title={title} className={buttonClass({ variant, size, className })}>
        {action.kind === "tel" ? <Phone aria-hidden /> : <Mail aria-hidden />}
        {label}
      </a>
    );
  }
  return (
    <ButtonLink href={action.href} title={title} variant={variant} size={size} className={className}>
      {label}
    </ButtonLink>
  );
}
