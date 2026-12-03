"use client";

import { ChevronDown } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { phraseDeLaSuite, type Bureau, type Filtres } from "@/architects/carnet";
import { Bouton } from "@/kit/bouton";
import { Avis } from "@/app/(app)/_outils/avis";
import { bureauxSuivants } from "./actions";
import { LigneBureau } from "./ligne-bureau";

/**
 * « Voir la suite » : la page suivante des bureaux s'ajoute sous la liste, sans recharger l'écran ni lire plus que ce qu'on
 * demande (une lecture par appui). Le focus va sur le premier bureau ajouté (clavier, lecteur d'écran). Les filtres changent :
 * la page est relue, et ce composant repart de zéro (clé posée par la page).
 */
export function SuiteDesBureaux({ filtres, dejaMontres, total }: { filtres: Filtres; dejaMontres: number; total: number }) {
  const [ajoutes, setAjoutes] = useState<Bureau[]>([]);
  const [totalLu, setTotalLu] = useState(total);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const liste = useRef<HTMLDivElement>(null);
  const montres = dejaMontres + ajoutes.length;
  const suite = phraseDeLaSuite(montres, totalLu);

  const charger = () =>
    demarrer(async () => {
      setErreur(null);
      const r = await bureauxSuivants(filtres, montres);
      if ("error" in r) return setErreur(r.error);
      const premier = ajoutes.length;
      setAjoutes((a) => [...a, ...r.bureaux.filter((b) => !a.some((x) => x.id === b.id))]);
      setTotalLu(r.total);
      // Après le rendu : le premier bureau ajouté prend le focus.
      requestAnimationFrame(() => liste.current?.querySelectorAll<HTMLElement>("[data-ouvre]")[premier]?.focus({ preventScroll: true }));
    });

  return (
    <>
      {ajoutes.length > 0 && (
        <div ref={liste} className="lg:grid lg:grid-cols-2">
          {ajoutes.map((b) => (
            <LigneBureau key={b.id} bureau={b} />
          ))}
        </div>
      )}
      {(suite || erreur) && (
        <div className="flex flex-col items-start gap-2.5 border-t border-filet px-[18px] pt-3 pb-2 sm:flex-row sm:items-center sm:justify-between">
          {suite && (
            <p className="text-second text-encre-2" aria-live="polite">
              {suite}
            </p>
          )}
          {suite && (
            <Bouton variante="secondaire" taille="compacte" icone={ChevronDown} enCours={enCours} onClick={charger} className="max-sm:w-full">
              {enCours ? "Chargement…" : "Voir la suite"}
            </Bouton>
          )}
          {erreur && !enCours && <Avis ton="erreur" className="w-full">{erreur}</Avis>}
        </div>
      )}
    </>
  );
}
