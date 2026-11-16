"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { rondClass } from "./bouton";
import { quandHistorique } from "./memoire-liste";
import { retourA } from "./retour-a";

/** Clé de sessionStorage : l'adresse (chemin) de la page de l'application vue juste avant celle-ci. */
const PRECEDENTE = "navigation:precedente";

/**
 * Retient, à chaque changement de page de l'application, le chemin de la page quittée. L'application installée n'a pas de
 * bouton retour du navigateur, et document.referrer y reste vide : c'est ce qui permet au rond retour de revenir en arrière
 * (la liste retrouve sa position) quand on vient bien de la page qu'il désigne. Posé une fois par (app)/layout.tsx.
 */
export function MemoirePages() {
  const pathname = usePathname();
  const actuelle = useRef<string | null>(null);
  /** Le dernier changement de page vient des flèches retour ou avant du navigateur (ou d'un retour du rond lui-même). */
  const parHistorique = useRef(false);
  useEffect(() => {
    // Retour ou avant dans l'historique : la page retenue ne dit plus d'où l'on vient (on ne sait pas ce qu'il y a derrière) ;
    // elle s'efface, et le rond ne peut jamais faire sortir de l'application.
    const surHistorique = () => {
      parHistorique.current = true;
      try {
        sessionStorage.removeItem(PRECEDENTE);
      } catch {
        // rien
      }
    };
    // Avant que le routeur de Next.js ne dessine la page retrouvée (kit/memoire-liste.ts).
    return quandHistorique(surHistorique);
  }, []);
  useEffect(() => {
    try {
      // Page chargée en entier (lien ouvert seul, rechargement, notification) ou atteinte par l'historique : aucune page de
      // l'application connue avant elle.
      if (actuelle.current === null || parHistorique.current) sessionStorage.removeItem(PRECEDENTE);
      else if (actuelle.current !== pathname) sessionStorage.setItem(PRECEDENTE, actuelle.current);
    } catch {
      // stockage bloqué : le rond retour mène simplement à son adresse
    }
    parHistorique.current = false;
    actuelle.current = pathname;
  }, [pathname]);
  return null;
}

/** Vient-on de cette page de l'application (même chemin), dans cet onglet ? */
export function vientDe(href: string) {
  try {
    const precedente = sessionStorage.getItem(PRECEDENTE);
    return precedente !== null && precedente === new URL(href, window.location.origin).pathname;
  } catch {
    return false;
  }
}

// Rond retour qui revient en arrière dans l'historique :
//   - vers une page qui a son adresse (Chantiers, Aujourd'hui) : seulement si la page retenue est bien celle qu'il désigne
//     (vientDe) ; on la retrouve à sa position. Sinon il y mène (jamais de boucle chantier ↔ offre) ;
//   - vers les résultats de la recherche (marque posée), qui n'ont pas d'adresse à eux : dès qu'une page du même site précède
//     (referrer) ou que la page retenue est la sienne ; on retrouve ses résultats tels qu'on les a quittés.
// marque : clé posée dans sessionStorage avant de revenir, que l'écran retrouvé lit (la recherche se rouvre avec son texte).
export function RondRetour({ href, label, marque }: { href: string; label: string; marque?: string }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      aria-label={retourA(label)}
      title={retourA(label)}
      className={rondClass({ variante: "flottant" })}
      onClick={(event) => {
        let memeSite = false;
        try {
          memeSite = Boolean(document.referrer) && new URL(document.referrer).origin === window.location.origin;
        } catch {
          memeSite = false;
        }
        // Venu de la page que désigne le rond (la liste des chantiers, par exemple) : un vrai retour, la position est gardée.
        // Le test du site d'origine ne vaut que pour la recherche (marque) : ailleurs, il ferait boucler chantier ↔ offre.
        if (window.history.length > 1 && (vientDe(href) || (marque !== undefined && memeSite))) {
          event.preventDefault();
          // Marque pour l'écran qu'on retrouve (la recherche se rouvre avec son texte) ; stockage bloqué : simple retour.
          if (marque) {
            try {
              sessionStorage.setItem(marque, "1");
            } catch {
              // rien
            }
          }
          router.back();
        }
      }}
    >
      <ChevronLeft aria-hidden />
    </Link>
  );
}
