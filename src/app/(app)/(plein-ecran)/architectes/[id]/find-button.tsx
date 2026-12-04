"use client";

import { Search } from "lucide-react";
import { BoutonTache } from "@/app/(app)/_outils/bouton-tache";
import { startToutChercher } from "@/app/(app)/(coque)/jobs-actions";

/**
 * « Tout chercher sur ce bureau » (v4.13) : le seul bouton de recherche de la fiche. Il enchaîne la lecture gratuite du site, le
 * registre du commerce, puis la recherche complète par l'IA sous le plafond (tâche de fond, quelques minutes au plus).
 */
export function FindButton({
  architectId,
  hasEmail,
  borne = false,
  secondaire = false,
  ceci = "ce bureau",
  dejaCherche = false,
  pasUnBureau = false,
}: {
  architectId: string;
  hasEmail: boolean;
  /** « ce bureau », « cette personne », « cette fiche ». */
  ceci?: string;
  /** Un dossier existe déjà : le bouton dit « Mettre à jour ». */
  dejaCherche?: boolean;
  /** Une personne ou une fiche « à classer » : la recherche légère des coordonnées professionnelles (jamais la complète). */
  pasUnBureau?: boolean;
  /** Relancée après « La recherche ne répond pas » : le suivi s'espace et s'arrête toujours. */
  borne?: boolean;
  /** Le plafond ne couvre pas une recherche : le bouton plein est « Régler le plafond », celui-ci passe en secondaire. */
  secondaire?: boolean;
}) {
  return (
    <BoutonTache
      start={() => startToutChercher(architectId)}
      label={pasUnBureau ? "Chercher ses coordonnées professionnelles" : dejaCherche ? "Mettre à jour" : `Tout chercher sur ${ceci}`}
      enCoursLabel="Recherche en cours…"
      aide="Quelques minutes au plus."
      icone={<Search aria-hidden />}
      variante={hasEmail || secondaire || dejaCherche ? "secondaire" : "principal"}
      suiviBorne={borne}
      large
      className="sm:[&>button]:w-auto"
    />
  );
}
