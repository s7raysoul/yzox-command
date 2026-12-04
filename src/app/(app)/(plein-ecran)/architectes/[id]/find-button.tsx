"use client";

import { Search } from "lucide-react";
import { BoutonTache } from "@/app/(app)/_outils/bouton-tache";
import { startArchitectSearch } from "@/app/(app)/(coque)/jobs-actions";

/** Recherche sur le web de l'e-mail et du téléphone de cette fiche (tâche de fond, environ 30 secondes, par l'IA). */
export function FindButton({
  architectId,
  hasEmail,
  borne = false,
  secondaire = false,
}: {
  architectId: string;
  hasEmail: boolean;
  /** Relancée après « La recherche ne répond pas » : le suivi s'espace et s'arrête toujours. */
  borne?: boolean;
  /** Le plafond ne couvre pas une recherche : le bouton plein est « Régler le plafond », celui-ci passe en secondaire. */
  secondaire?: boolean;
}) {
  return (
    <BoutonTache
      start={() => startArchitectSearch(architectId)}
      label={hasEmail ? "Chercher à nouveau ses coordonnées" : "Chercher son e-mail et son téléphone"}
      enCoursLabel="Recherche sur le web…"
      aide="Quelques minutes au plus."
      icone={<Search aria-hidden />}
      variante={hasEmail || secondaire ? "secondaire" : "principal"}
      suiviBorne={borne}
      large
      className="sm:[&>button]:w-auto"
    />
  );
}
