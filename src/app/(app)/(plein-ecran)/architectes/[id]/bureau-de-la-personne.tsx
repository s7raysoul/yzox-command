"use client";

import { Building2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bouton } from "@/kit/bouton";
import { withOrigin } from "@/lib/origins";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { Avis } from "@/app/(app)/_outils/avis";
import { rattacherBureau, type BureauTrouve } from "@/app/(app)/(coque)/architectes/actions";
import { ChoixDuBureau } from "../choix-du-bureau";

/**
 * Le bureau d'une personne, sur sa fiche : un lien vers la fiche du bureau, et « Changer » (chercher un autre bureau du carnet,
 * ou le retirer). Sans bureau : « Ajouter son bureau ». Rien n'est lu à l'ouverture du panneau ; la recherche part quand on tape.
 */
export function BureauDeLaPersonne({ personneId, bureau }: { personneId: string; bureau: BureauTrouve | null }) {
  const [ouvert, setOuvert] = useState(false);
  const [choix, setChoix] = useState<BureauTrouve | null>(bureau);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  const montrer = useMessage();

  const enregistrer = () =>
    demarrer(async () => {
      setErreur(null);
      const r = await rattacherBureau(personneId, choix?.id ?? null);
      if (r?.error) return setErreur(r.error);
      setOuvert(false);
      if (r?.message) montrer(r.message);
      router.refresh();
    });

  return (
    <>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-second text-encre-2">
        <Building2 aria-hidden className="size-4 shrink-0 stroke-2" />
        {bureau ? (
          <>
            <span>Travaille chez</span>
            <Link href={withOrigin(`/architectes/${bureau.id}`, "architecte", personneId)} className="-my-3 inline-flex min-h-11 items-center font-bold text-action-texte hover:underline focus-visible:outline-3 focus-visible:outline-focus">
              {bureau.nom}
            </Link>
          </>
        ) : (
          <span>Bureau pas indiqué</span>
        )}
        <button
          type="button"
          onClick={() => {
            setChoix(bureau);
            setErreur(null);
            setOuvert(true);
          }}
          className="-my-3 inline-flex min-h-11 items-center px-2 font-bold text-action-texte hover:underline focus-visible:outline-3 focus-visible:outline-focus"
        >
          {bureau ? "Changer" : "Ajouter son bureau"}
        </button>
      </p>
      <Panneau ouvert={ouvert} onFermer={() => setOuvert(false)} verrouille={enCours} titre="Son bureau" intro="Un bureau déjà dans le carnet.">
        <div className="space-y-4">
          <ChoixDuBureau key={String(ouvert)} label="Bureau" initial={bureau} onChoisir={setChoix} desactive={enCours} />
          {erreur && !enCours && <Avis ton="erreur">{erreur}</Avis>}
          <Bouton large enCours={enCours} disabled={(choix?.id ?? null) === (bureau?.id ?? null)} onClick={enregistrer}>
            {choix ? "Enregistrer" : bureau ? "Retirer son bureau" : "Enregistrer"}
          </Bouton>
        </div>
      </Panneau>
    </>
  );
}
