"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { adresseAvecNombre, lireNombreMontre, phraseDeLaSuite, requeteDeLaListe, type Fiche, type Filtres } from "@/architects/carnet";
import { positionRetenue } from "@/kit/memoire-liste";
import { Bouton } from "@/kit/bouton";
import { Avis } from "@/app/(app)/_outils/avis";
import { fichesSuivantes } from "./actions";
import { LigneFiche } from "./ligne-fiche";

/**
 * « Voir la suite » : la page suivante des fiches s'ajoute sous la liste, sans recharger l'écran ni lire plus que ce qu'on
 * demande (une lecture par appui). Le focus va sur la première fiche ajoutée (clavier, lecteur d'écran). L'adresse garde le
 * nombre montré (`n`) pour le retour. Les filtres changent : la page est relue, et ce composant repart de zéro (clé posée par
 * la page).
 */
export function SuiteDesFiches({ filtres, dejaMontres, total }: { filtres: Filtres; dejaMontres: number; total: number }) {
  const [ajoutes, setAjoutes] = useState<Fiche[]>([]);
  const [totalLu, setTotalLu] = useState(total);
  const [erreur, setErreur] = useState<string | null>(null);
  const [enCours, demarrer] = useTransition();
  const liste = useRef<HTMLDivElement>(null);
  const montres = dejaMontres + ajoutes.length;
  const suite = phraseDeLaSuite(montres, totalLu, filtres.nature);

  // Retour par l'historique : le routeur peut resservir la page telle qu'elle était au premier chargement (50 fiches), alors
  // que l'adresse dit combien en étaient montrées (`n`). La liste se complète alors en une lecture, puis se repose à la
  // position retenue. Rien quand la page a déjà été relue avec `n` (le cas d'un rechargement).
  // La position retenue, lue avant que la page ne défile (RetenirDefilement la réécrit dès que le navigateur la ramène au bout
  // d'une liste encore courte).
  const [yRetenu] = useState(() => (typeof window === "undefined" ? null : positionRetenue("architectes")));
  useEffect(() => {
    // Borné au total lu par la page : une liste devenue plus courte que `n` ne relit rien pour rien.
    const voulu = Math.min(lireNombreMontre(Object.fromEntries(new URLSearchParams(window.location.search))), total);
    if (voulu <= dejaMontres) return;
    let fini = false;
    fichesSuivantes(filtres, dejaMontres, voulu - dejaMontres)
      .then((r) => {
        if (fini || "error" in r) return;
        setAjoutes(r.fiches);
        setTotalLu(r.total);
        const y = yRetenu;
        if (y !== null) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)));
      })
      .catch(() => {
        // hors ligne : la liste reste au début, « Voir la suite » reste là
      });
    return () => {
      fini = true;
    };
    // Une seule fois par liste (la page la recrée quand les filtres changent).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const charger = () =>
    demarrer(async () => {
      setErreur(null);
      const r = await fichesSuivantes(filtres, montres);
      if ("error" in r) return setErreur(r.error);
      const premier = ajoutes.length;
      setAjoutes((a) => [...a, ...r.fiches.filter((b) => !a.some((x) => x.id === b.id))]);
      setTotalLu(r.total);
      // L'adresse retient combien de fiches sont montrées (remplacée, pas empilée) : le retour d'une fiche relit la liste
      // jusque-là en une seule lecture (200 au plus ; au-delà, « Voir la suite » reprend).
      const total = montres + r.fiches.length;
      try {
        window.history.replaceState(window.history.state, "", adresseAvecNombre(filtres, total));
      } catch {
        // rien : la liste reviendra simplement au début
      }
      // Après le rendu : la première fiche ajoutée prend le focus.
      requestAnimationFrame(() => liste.current?.querySelectorAll<HTMLElement>("[data-ouvre]")[premier]?.focus({ preventScroll: true }));
    });

  return (
    <>
      {ajoutes.length > 0 && (
        <div ref={liste} className="lg:grid lg:grid-cols-2">
          {ajoutes.map((b) => (
            <LigneFiche key={b.id} fiche={b} liste={requeteDeLaListe(filtres)} />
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
