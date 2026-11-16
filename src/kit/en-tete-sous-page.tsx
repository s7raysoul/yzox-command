import { ChevronLeft } from "lucide-react";
import { RondLien } from "./bouton";
import { cn } from "./cn";
import { retourA } from "./retour-a";
import { RondRetour } from "./rond-retour";

// En-tête d'une sous-page (maquette D : un chantier, la lettre) : rond retour à gauche, petit titre gris centré (où l'on est),
// rond d'action à droite (ouvrir la source, modifier). Le grand titre de la page vient dessous, dans la page.

export function EnTeteSousPage({
  retour,
  titre,
  action,
  className,
}: {
  /**
   * Page d'où l'on vient : son nom est lu sur le rond (« Retour à Chantiers »). arriere : revenir en arrière dans l'historique
   * quand c'est possible (venu des résultats de la recherche), sinon aller à href.
   */
  retour: { href: string; label: string; arriere?: boolean; marque?: string };
  titre?: React.ReactNode;
  /** Un rond d'action (RondLien ou BoutonRond, variante « flottant »). */
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid grid-cols-[48px_1fr_48px] items-center gap-2 px-3 pt-1", className)}>
      {retour.arriere ? (
        <RondRetour href={retour.href} label={retour.label} marque={retour.marque} />
      ) : (
        <RondLien href={retour.href} icone={ChevronLeft} label={retourA(retour.label)} variante="flottant" />
      )}
      <p className="min-w-0 truncate text-center text-courant font-bold text-encre-2">{titre}</p>
      <span className="flex justify-end">{action}</span>
    </div>
  );
}
