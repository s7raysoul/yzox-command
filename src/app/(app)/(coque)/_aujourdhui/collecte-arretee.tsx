import { CirclePause } from "lucide-react";
import Link from "next/link";

/**
 * Aujourd'hui, tout en haut, quand la collecte du matin est arrêtée dans les Réglages : une ligne sobre (pas une alerte),
 * avec le lien pour la remettre en route.
 */
export function CollecteArretee() {
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 text-courant text-encre-2 lg:px-0">
      <CirclePause aria-hidden className="size-5 shrink-0 stroke-2" />
      <span>La collecte automatique est arrêtée.</span>
      <Link
        href="/parametres#collecte-du-matin"
        className="-mx-1 inline-flex min-h-12 items-center rounded-tuile px-1 font-bold text-action-texte underline-offset-2 hover:underline"
      >
        La remettre en route
      </Link>
    </p>
  );
}
