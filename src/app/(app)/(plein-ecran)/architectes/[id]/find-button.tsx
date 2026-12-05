"use client";

import { Search } from "lucide-react";
import { useState } from "react";
import { dollars } from "@/architects/phrases";
import { Bouton } from "@/kit/bouton";
import { BoutonTache } from "@/app/(app)/_outils/bouton-tache";
import { startToutChercher } from "@/app/(app)/(coque)/jobs-actions";

/**
 * Le seul bouton de recherche de la fiche (v4.13).
 *   - un bureau : « Tout chercher sur ce bureau » (« Mettre à jour » ensuite) : la lecture gratuite du site et du registre,
 *     puis la recherche complète par l'IA sous le plafond ; une recherche complète de moins de sept jours : un premier appui
 *     arme le bouton (« Relancer la recherche payante ? »), un second la lance ;
 *   - une personne ou une fiche « à classer » : « Chercher ses coordonnées professionnelles » (la recherche légère).
 * L'aide dit ce qui est gratuit et ce qui est payant.
 */
export function FindButton({
  architectId,
  hasEmail,
  borne = false,
  secondaire = false,
  ceci = "ce bureau",
  dejaCherche = false,
  completRecente = false,
  reserve = null,
  pasUnBureau = false,
  plafond = "ok",
  reglerLePlafond = null,
}: {
  architectId: string;
  hasEmail: boolean;
  /** Relancée après « La recherche ne répond pas » : le suivi s'espace et s'arrête toujours. */
  borne?: boolean;
  /** Le plafond ne couvre pas une recherche : le bouton plein est « Régler le plafond », celui-ci passe en secondaire. */
  secondaire?: boolean;
  /** « ce bureau », « cette personne », « cette fiche ». */
  ceci?: string;
  /** Une recherche complète existe déjà : le bouton dit « Mettre à jour ». */
  dejaCherche?: boolean;
  /** La dernière recherche complète date de moins de sept jours (rechercheCompleteRecente, calculé par le serveur). */
  completRecente?: boolean;
  /** La réserve d'une recherche complète (dollars), pour le dire. */
  reserve?: number | null;
  /** Une personne ou une fiche « à classer » : la recherche légère des coordonnées professionnelles (jamais la complète). */
  pasUnBureau?: boolean;
  /** Le plafond du mois : réglé et suffisant (« ok »), à 0 (« zero »), ou ce qui reste ne couvre pas une recherche complète (« court »). */
  plafond?: "ok" | "zero" | "court";
  /** L'adresse des Réglages du plafond (retour à la fiche) : un lien sous un résultat qui parle du plafond. */
  reglerLePlafond?: string | null;
}) {
  const [arme, setArme] = useState(false);
  const aide = pasUnBureau
    ? "Lecture de son site connu : gratuite ; recherche par l'IA : payante, sous votre plafond."
    : plafond === "zero"
      ? "Lecture du site et du registre : gratuite ; la recherche complète par l'IA attend que le plafond soit réglé."
      : plafond === "court"
        ? "Lecture du site et du registre : gratuite ; la recherche complète par l'IA ne partira pas : il ne reste pas assez de plafond ce mois."
        : `Lecture du site et du registre : gratuite ; recherche complète par l'IA : payante, jusqu'à ${reserve !== null ? dollars(reserve) : "quelques dollars"} de votre plafond.`;
  const variante = hasEmail || secondaire || dejaCherche || pasUnBureau ? "secondaire" : "principal";
  // Une recherche complète récente : le premier appui arme le bouton, sans rien lancer.
  if (!pasUnBureau && completRecente && !arme) {
    return (
      <div className="flex flex-col gap-1.5 sm:[&>button]:w-auto">
        <Bouton variante="secondaire" icone={Search} large onClick={() => setArme(true)}>
          Mettre à jour
        </Bouton>
        <p className="text-second text-encre-2">{aide}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <BoutonTache
        start={() => startToutChercher(architectId)}
        label={pasUnBureau ? "Chercher ses coordonnées professionnelles" : arme ? "Relancer la recherche payante ?" : dejaCherche ? "Mettre à jour" : `Tout chercher sur ${ceci}`}
        enCoursLabel="Recherche en cours…"
        aide="Quelques minutes au plus."
        icone={<Search aria-hidden />}
        variante={variante}
        suiviBorne={borne}
        lienPlafond={pasUnBureau ? undefined : reglerLePlafond}
        large
        className="sm:[&>button]:w-auto"
      />
      <p className="text-second text-encre-2">{arme ? `Une recherche complète a été faite il y a moins de sept jours. ${aide}` : aide}</p>
    </div>
  );
}
