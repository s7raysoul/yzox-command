"use client";

import { History, MailX, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Nature } from "@/architects/carnet";
import { quiEst } from "@/architects/fiche";
import { Bouton } from "@/kit/bouton";
import { ZoneTexte } from "@/kit/champ";
import { useMessage } from "@/kit/message";
import { Panneau } from "@/kit/panneau";
import { Avis } from "@/app/(app)/_outils/avis";
import { autresFichesMemeAdresse, marquerNePlusContacter } from "@/app/(app)/(coque)/architectes/actions";

/** Ce que fait la marque, dit pareil partout (la fiche, le panneau, la liste). */
export const CE_QUE_FAIT_LA_MARQUE = "Plus aucune lettre ni relance ne partira vers cette adresse, et ses coordonnées ne seront plus cherchées.";
/** Ce que fait le retrait de la marque, dit avant de le confirmer. */
const CE_QUE_FAIT_LE_RETRAIT = "Les lettres et relances pourront de nouveau partir, et ses coordonnées seront de nouveau cherchées.";

/**
 * « Ne plus contacter » (loi sur la protection des données) : un geste clair et réversible, confirmé dans les deux sens. Pas
 * marquée : une carte sobre en bas de la fiche dit ce que fait la marque ; « Ne plus contacter » ouvre un panneau avec une
 * raison courte facultative. Marquée : une tuile grise en haut de la fiche (depuis quand, par qui, la raison) et « Retirer la
 * marque », qui demande confirmation. L'historique (journal de la base) se lit dessous quand il dit plus que la marque en
 * cours. Ce n'est pas une alarme : du gris, une icône, des mots.
 */
export function NePlusContacter({
  architectId,
  nom,
  nature,
  marque,
  historique,
}: {
  architectId: string;
  nom: string;
  nature: Nature | null;
  marque: { depuis: string; par: string | null; raison: string | null } | null;
  historique: string | null;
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
  // L'adresse partagée avec d'autres fiches (lue à l'ouverture du panneau, seulement pour poser la marque).
  const [partage, setPartage] = useState<{ noms: string[]; total: number } | null>(null);
  const ouvrir = () => {
    setRaison("");
    setErreur(null);
    setPartage(null);
    setOuvert(true);
    if (!marque) {
      autresFichesMemeAdresse(architectId)
        .then((r) => setPartage(r.total > 0 ? r : null))
        .catch(() => setPartage(null));
    }
  };

  const ligneHistorique = historique && (
    <p className="mt-1.5 flex items-start gap-1.5 text-second text-encre-2 [overflow-wrap:anywhere]">
      <History aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
      <span>Historique : {historique}</span>
    </p>
  );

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
        <div className="pl-7">
          {marque.raison && <p className="mt-1 text-second text-encre-2 [overflow-wrap:anywhere]">Raison : {marque.raison}</p>}
          <p className="mt-1 text-second text-encre-2">{CE_QUE_FAIT_LA_MARQUE}</p>
          {ligneHistorique}
          <Bouton variante="secondaire" taille="compacte" icone={RotateCcw} onClick={ouvrir} className="mt-2.5">
            Retirer la marque
          </Bouton>
        </div>
        <Panneau ouvert={ouvert} onFermer={() => setOuvert(false)} verrouille={enCours} titre={`Retirer la marque de ${nom} ?`} intro={CE_QUE_FAIT_LE_RETRAIT}>
          <div className="space-y-3">
            {erreur && !enCours && <Avis ton="erreur">{erreur}</Avis>}
            <Bouton large variante="encre" icone={RotateCcw} enCours={enCours} onClick={() => changer(false)}>
              Retirer la marque
            </Bouton>
            <Bouton large variante="secondaire" disabled={enCours} onClick={() => setOuvert(false)}>
              Garder la marque
            </Bouton>
          </div>
        </Panneau>
      </section>
    );
  }

  const { ce } = quiEst(nature);
  return (
    <>
      <div className="space-y-3 px-[18px] pb-3">
        <p className="text-courant text-encre-2">
          Si {ce} demande à ne plus recevoir de messages : {CE_QUE_FAIT_LA_MARQUE.charAt(0).toLowerCase() + CE_QUE_FAIT_LA_MARQUE.slice(1)}
        </p>
        {ligneHistorique}
        <Bouton variante="secondaire" taille="compacte" icone={MailX} onClick={ouvrir}>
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
          {partage && (
            <Avis ton="attention">
              {`Cette adresse est aussi celle de ${partage.noms.join(", ")}${partage.total > partage.noms.length ? ` et de ${partage.total - partage.noms.length} autre${partage.total - partage.noms.length > 1 ? "s" : ""}` : ""} : les lettres vers elle seront bloquées aussi.`}
            </Avis>
          )}
          {erreur && !enCours && <Avis ton="erreur">{erreur}</Avis>}
          <Bouton large variante="encre" icone={MailX} enCours={enCours} onClick={() => changer(true)}>
            Ne plus contacter
          </Bouton>
        </div>
      </Panneau>
    </>
  );
}
