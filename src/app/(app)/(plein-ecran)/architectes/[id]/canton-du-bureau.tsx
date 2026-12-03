"use client";

import { Check, MapPin, MapPinned, Pencil, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cantonsPourChoisir, nomDuCanton, SOURCE_COURTE } from "@/architects/cantons";
import { Bouton } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { Option, Panneau } from "@/kit/panneau";
import { Avis } from "@/app/(app)/_outils/avis";
import { Choix } from "@/app/(app)/_outils/champs";
import { changerCanton } from "@/app/(app)/(coque)/architectes/actions";

const CANTONS = cantonsPourChoisir();

/**
 * Le canton d'un bureau sur sa fiche : le canton et d'où il vient (déduit de l'adresse, ou choisi à la main : il ne bouge
 * plus), et « Changer ». Sans canton, ce n'est pas une erreur : la fiche propose de le choisir. Le panneau : les quatre
 * cantons de l'application d'un appui, les autres dans une liste, et « Laisser l'adresse décider » pour un canton choisi.
 */
export function CantonDuBureau({ architectId, nom, canton, source }: { architectId: string; nom: string; canton: string | null; source: string | null }) {
  const [ouvert, setOuvert] = useState(false);
  const [autre, setAutre] = useState("");
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  const montrer = useMessage();

  const choisir = (sigle: string) =>
    demarrer(async () => {
      setErreur(null);
      const r = await changerCanton(architectId, sigle);
      if (r?.error) return setErreur(r.error);
      setOuvert(false);
      if (r?.message) montrer(r.message);
      router.refresh();
    });

  const detail = !canton
    ? "Choisissez-le : le bureau se retrouvera dans son canton."
    : source === "main"
      ? "Choisi à la main : il ne change plus avec l'adresse."
      : `Déduit de l'adresse (${SOURCE_COURTE}).`;

  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-tuile bg-carte px-4 py-3 shadow-carte">
      <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-carte-2 text-[15px] font-bold text-encre">
        {canton ?? <MapPin className="size-[22px] stroke-2" />}
      </span>
      <p className="min-w-0 flex-1 basis-40">
        <span className="block text-courant font-semibold">{canton ? `Canton : ${nomDuCanton(canton)}` : "Canton pas connu"}</span>
        <span className="mt-0.5 block text-second text-encre-2">{detail}</span>
      </p>
      <Bouton
        variante={canton ? "secondaire" : "principal"}
        taille="compacte"
        icone={canton ? Pencil : MapPinned}
        onClick={() => {
          setErreur(null);
          setAutre("");
          setOuvert(true);
        }}
        className="max-sm:w-full"
      >
        {canton ? "Changer" : "Choisir le canton"}
      </Bouton>

      <Panneau ouvert={ouvert} onFermer={() => setOuvert(false)} verrouille={enCours} titre={`Canton de ${nom}`} intro="Celui où se trouve le bureau. Votre choix ne change plus avec l'adresse.">
        <div className="space-y-2">
          {CANTONS.filter((c) => c.application).map((c) => (
            <Option
              key={c.sigle}
              titre={c.nom}
              detail={c.sigle === canton ? "Le canton actuel" : undefined}
              icone={c.sigle === canton ? Check : MapPin}
              aria-current={c.sigle === canton ? "true" : undefined}
              disabled={enCours}
              onClick={() => choisir(c.sigle)}
            />
          ))}
        </div>
        <div className="mt-4 flex flex-col gap-2.5 border-t border-filet pt-4">
          <Choix label="Un autre canton" value={autre} onChange={(ev) => setAutre(ev.target.value)} disabled={enCours}>
            <option value="">Choisir dans la liste</option>
            {CANTONS.filter((c) => !c.application).map((c) => (
              <option key={c.sigle} value={c.sigle}>
                {c.nom}
              </option>
            ))}
          </Choix>
          <Bouton variante="secondaire" taille="compacte" disabled={!autre} enCours={enCours} onClick={() => choisir(autre)} className="self-start">
            Choisir ce canton
          </Bouton>
        </div>
        {source === "main" && (
          <div className="mt-4 border-t border-filet pt-3">
            <Option icone={RotateCcw} titre="Laisser l'adresse décider" detail="Le canton se déduira de l'adresse, s'il peut l'être." disabled={enCours} onClick={() => choisir("")} />
          </div>
        )}
        {erreur && !enCours && <Avis ton="erreur" className="mt-3">{erreur}</Avis>}
      </Panneau>
    </div>
  );
}
