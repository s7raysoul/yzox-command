"use client";

import { MailX, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bouton } from "@/kit/bouton";
import { ZoneTexte } from "@/kit/champ";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { Avis } from "@/app/(app)/_outils/avis";
import { marquerNePlusContacter } from "@/app/(app)/(coque)/architectes/actions";

/** Ce que fait la marque, dit pareil partout (la fiche, le panneau, la liste). */
export const CE_QUE_FAIT_LA_MARQUE = "Plus aucune lettre ni relance ne partira vers cette adresse, et ses coordonnées ne seront plus cherchées.";

/**
 * « Ne plus contacter » (loi sur la protection des données) : un geste clair et réversible. Pas marquée : une carte sobre en bas
 * de la fiche dit ce que fait la marque, et « Ne plus contacter » ouvre un panneau avec une raison courte facultative. Marquée :
 * une tuile grise en haut de la fiche (depuis quand, par qui, la raison) et « Retirer la marque ». Ce n'est pas une alarme :
 * du gris, une icône, des mots.
 */
export function NePlusContacter({
  architectId,
  nom,
  marque,
}: {
  architectId: string;
  nom: string;
  marque: { depuis: string; par: string | null; raison: string | null } | null;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [raison, setRaison] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  const montrer = useMessage();

  const changer = (marquer: boolean) =>
    demarrer(async () => {
      setErreur(null);
      const r = await marquerNePlusContacter(architectId, marquer, raison);
      if (r?.error) return setErreur(r.error);
      setOuvert(false);
      if (r?.message) montrer(r.message);
      router.refresh();
    });

  if (marque) {
    return (
      <section aria-label="Ne plus contacter" className="mt-3 rounded-tuile bg-carte-2 px-4 py-3">
        <p className="flex items-start gap-2 text-courant font-semibold">
          <MailX aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
          <span>
            Ne plus contacter, depuis le {marque.depuis}
            {marque.par ? ` (noté par ${marque.par})` : ""}.
          </span>
        </p>
        {marque.raison && <p className="mt-1 pl-7 text-second text-encre-2 [overflow-wrap:anywhere]">Raison : {marque.raison}</p>}
        <p className="mt-1 pl-7 text-second text-encre-2">{CE_QUE_FAIT_LA_MARQUE}</p>
        <div className="mt-2.5 pl-7">
          <Bouton variante="secondaire" taille="compacte" icone={RotateCcw} enCours={enCours} onClick={() => changer(false)}>
            Retirer la marque
          </Bouton>
        </div>
        {erreur && !enCours && <Avis ton="erreur" className="mt-2.5">{erreur}</Avis>}
      </section>
    );
  }

  return (
    <>
      <div className="space-y-3 px-[18px] pb-3">
        <p className="text-courant text-encre-2">Si cette personne ou ce bureau demande à ne plus recevoir de messages : {CE_QUE_FAIT_LA_MARQUE.charAt(0).toLowerCase() + CE_QUE_FAIT_LA_MARQUE.slice(1)}</p>
        <Bouton
          variante="secondaire"
          taille="compacte"
          icone={MailX}
          onClick={() => {
            setRaison("");
            setErreur(null);
            setOuvert(true);
          }}
        >
          Ne plus contacter
        </Bouton>
      </div>
      <Panneau ouvert={ouvert} onFermer={() => setOuvert(false)} verrouille={enCours} titre={`Ne plus contacter ${nom}`} intro={`${CE_QUE_FAIT_LA_MARQUE} Vous pourrez retirer la marque.`}>
        <div className="space-y-4">
          <ZoneTexte
            label="Raison (facultative)"
            rows={2}
            maxLength={300}
            value={raison}
            onChange={(e) => setRaison(e.target.value)}
            placeholder="Demandé par téléphone, par e-mail…"
            aide="Toute l'équipe la lit. 300 caractères au plus."
          />
          {erreur && !enCours && <Avis ton="erreur">{erreur}</Avis>}
          <Bouton large variante="encre" icone={MailX} enCours={enCours} onClick={() => changer(true)}>
            Ne plus contacter
          </Bouton>
        </div>
      </Panneau>
    </>
  );
}
