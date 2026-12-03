"use client";

import { Building2, CircleHelp, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Nature } from "@/architects/carnet";
import { Bouton } from "@/kit/bouton";
import { useMessage } from "@/kit/message";
import { Option, Panneau } from "@/kit/panneau";
import { Avis } from "@/app/(app)/_outils/avis";
import { changerNature } from "@/app/(app)/(coque)/architectes/actions";

/**
 * Bureau ou personne, sur la fiche. Pas encore classée : une tuile pose la question, et un appui répond (« C'est un bureau »,
 * « C'est une personne »). Classée : une ligne discrète (« Bureau ») et « Changer », qui ouvre les trois choix (dont « Je ne
 * sais pas »). Un bureau qui a des personnes ne change pas de nature : la base le dit, et le message s'affiche ici.
 */
export function NatureDeLaFiche({ architectId, nature, personnes }: { architectId: string; nature: Nature | null; personnes: number }) {
  const [ouvert, setOuvert] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const router = useRouter();
  const montrer = useMessage();

  const choisir = (n: Nature | "") =>
    demarrer(async () => {
      setErreur(null);
      const r = await changerNature(architectId, n);
      if (r?.error) return setErreur(r.error);
      setOuvert(false);
      if (r?.message) montrer(r.message);
      router.refresh();
    });

  if (!nature) {
    return (
      <div className="mt-3 rounded-tuile bg-carte px-4 py-3 shadow-carte">
        <p className="flex items-center gap-2 text-courant font-semibold">
          <CircleHelp aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
          Bureau ou personne ?
        </p>
        <p className="mt-0.5 text-second text-encre-2">Le carnet n&apos;a pas su le dire. Un appui suffit.</p>
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <Bouton variante="secondaire" taille="compacte" icone={Building2} enCours={enCours} onClick={() => choisir("bureau")} aria-label="C'est un bureau">
            Bureau
          </Bouton>
          <Bouton variante="secondaire" taille="compacte" icone={UserRound} enCours={enCours} onClick={() => choisir("personne")} aria-label="C'est une personne">
            Personne
          </Bouton>
        </div>
        {erreur && !enCours && <Avis ton="erreur" className="mt-2.5">{erreur}</Avis>}
      </div>
    );
  }

  const Icone = nature === "bureau" ? Building2 : UserRound;
  return (
    <>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-second text-encre-2">
        <Icone aria-hidden className="size-4 shrink-0 stroke-2" />
        <span className="font-semibold text-encre">{nature === "bureau" ? "Bureau" : "Personne"}</span>
        <button
          type="button"
          onClick={() => {
            setErreur(null);
            setOuvert(true);
          }}
          className="-my-3 inline-flex min-h-11 items-center px-2 font-bold text-action-texte hover:underline focus-visible:outline-3 focus-visible:outline-focus"
          aria-label={`Changer : ${nature === "bureau" ? "bureau" : "personne"}`}
        >
          Changer
        </button>
      </p>
      <Panneau ouvert={ouvert} onFermer={() => setOuvert(false)} verrouille={enCours} titre="Bureau ou personne ?">
        <div className="space-y-2">
          <Option icone={Building2} titre="Un bureau" detail={nature === "bureau" ? "Ce qu'elle est aujourd'hui" : undefined} disabled={enCours} onClick={() => choisir("bureau")} />
          <Option
            icone={UserRound}
            titre="Une personne"
            detail={nature === "personne" ? "Ce qu'elle est aujourd'hui" : personnes > 0 ? `D'abord détacher ses ${personnes} personnes` : undefined}
            disabled={enCours}
            onClick={() => choisir("personne")}
          />
          <Option icone={CircleHelp} titre="Je ne sais pas" detail="La fiche revient dans « À classer »." disabled={enCours} onClick={() => choisir("")} />
        </div>
        {erreur && !enCours && <Avis ton="erreur" className="mt-3">{erreur}</Avis>}
      </Panneau>
    </>
  );
}
