"use client";

import { ArrowLeft, Lock } from "lucide-react";
import { startTransition, useActionState } from "react";
import { Bouton, BoutonLien } from "@/kit/bouton";
import { Champ } from "@/kit/champ";
import { RetourAction } from "@/app/(app)/_outils/avis";
import { reglerPlafondCoordonnees } from "./coordonnees-actions";

/**
 * Le plafond mensuel de la recherche des coordonnées : un champ en dollars, comme les autres réglages de l'équipe (réservé aux
 * administrateurs côté serveur). readOnly : un membre voit le plafond sans pouvoir le changer, et une phrase le dit.
 */
export function PlafondForm({ plafond, readOnly, retour = null }: { plafond: number | null; readOnly: boolean; retour?: string | null }) {
  const [etat, action, enCours] = useActionState(reglerPlafondCoordonnees, null);
  return (
    <form
      action={action}
      // Soumission manuelle : React ne vide pas le champ quand la saisie est refusée.
      onSubmit={(e) => {
        e.preventDefault();
        const donnees = new FormData(e.currentTarget);
        startTransition(() => action(donnees));
      }}
      className="space-y-3 px-[18px] pt-1 pb-3"
    >
      <fieldset disabled={readOnly} className="min-w-0">
        <legend className="sr-only">Plafond de la recherche des coordonnées</legend>
        <Champ
          label="Plafond par mois, en dollars"
          name="plafond"
          inputMode="decimal"
          autoComplete="off"
          defaultValue={plafond === null ? "" : String(plafond).replace(".", ",")}
          aide="0 : aucune recherche. Chaque recherche est payée au service d'IA ; elle ne part que si le reste du mois la couvre."
        />
      </fieldset>
      {readOnly ? (
        <p className="flex items-start gap-2 px-1 text-second font-semibold text-encre-2">
          <Lock aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
          Seul un administrateur peut changer le plafond.
        </p>
      ) : (
        <>
          <RetourAction etat={etat} enCours={enCours} />
          <Bouton type="submit" enCours={enCours} large className="sm:w-auto">
            {enCours ? "Enregistrement…" : "Enregistrer"}
          </Bouton>
        </>
      )}
      {/* Venu d'une fiche (chemin interne validé par la page) : y revenir d'un appui. */}
      {retour && (
        <BoutonLien href={retour} variante="secondaire" icone={ArrowLeft} large className="sm:w-auto">
          Revenir à la fiche
        </BoutonLien>
      )}
    </form>
  );
}
