"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useOptimistic, useState, useTransition } from "react";
import type { Affichage } from "./affichage";
import { choisirAffichage, choisirSoleil } from "./affichage-actions";

type Reglage = { affichage: Affichage; soleil: boolean };

type AffichageContexte = Reglage & {
  choisir(a: Affichage): void;
  basculerSoleil(): void;
  enCours: boolean;
  /** Erreur rendue par l'action (« Réglage inconnu. »), affichée par Réglages (« Cet appareil ») ; null sinon. */
  erreur: string | null;
};

const Contexte = createContext<AffichageContexte | null>(null);

/**
 * Conteneur des thèmes de la coque : globals.css lit data-theme et data-soleil par :root:has(.coque…). Le réglage affiché est
 * optimiste : le thème change à l'appui, sans attendre le rendu serveur de la page (refresh() de l'action), puis revient de
 * lui-même à la valeur du serveur à la fin de la transition. « contents » : aucune boîte, la mise en page ne bouge pas ;
 * className : la police v4 (Figtree), transmise à toute la coque.
 */
export function Coque({ affichage, soleil, className, children }: { affichage: Affichage; soleil: boolean; className?: string; children: React.ReactNode }) {
  const [etat, poserOptimiste] = useOptimistic<Reglage>({ affichage, soleil });
  const [enCours, startTransition] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const router = useRouter();

  function appliquer(suivant: Reglage, action: () => Promise<{ error?: string }>) {
    setErreur(null);
    startTransition(async () => {
      poserOptimiste(suivant);
      try {
        const { error } = await action();
        if (error) setErreur(error);
      } catch (e) {
        // Le réglage d'avant revient à la fin de la transition, la feuille dit pourquoi.
        setErreur("Réglage non enregistré. Réessayez.");
        // Session expirée : le proxy renvoie l'action vers /login ; le rafraîchissement du routeur suit cette redirection.
        // Pas hors réseau (fetch rejeté par une TypeError) : le routeur rechargerait la page entière, sans réseau.
        if (!(e instanceof TypeError)) router.refresh();
      }
    });
  }

  const valeur: AffichageContexte = {
    ...etat,
    enCours,
    erreur,
    choisir: (a) => {
      if (a !== etat.affichage) appliquer({ ...etat, affichage: a }, () => choisirAffichage(a));
    },
    basculerSoleil: () => {
      const allume = !etat.soleil;
      appliquer({ ...etat, soleil: allume }, () => choisirSoleil(allume));
    },
  };

  return (
    <Contexte value={valeur}>
      <div className={className ? `coque contents ${className}` : "coque contents"} data-theme={etat.affichage} data-soleil={etat.soleil ? "" : undefined}>
        {children}
      </div>
    </Contexte>
  );
}

/** Réglage affiché (optimiste) et ses deux gestes ; à lire dans Réglages (« Cet appareil ») et la Carte. */
export function useAffichage(): AffichageContexte {
  const contexte = useContext(Contexte);
  if (!contexte) throw new Error("useAffichage() doit être appelé dans la coque (<Coque>).");
  return contexte;
}
