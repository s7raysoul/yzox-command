"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { rondClass } from "./bouton";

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
  useEffect(() => {
    try {
      // Page chargée en entier (lien ouvert seul, rechargement) : aucune page de l'application avant elle dans cet historique.
      if (actuelle.current === null) sessionStorage.removeItem(PRECEDENTE);
      else if (actuelle.current !== pathname) sessionStorage.setItem(PRECEDENTE, actuelle.current);
    } catch {
      // stockage bloqué : le rond retour mène simplement à son adresse
    }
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

// Rond retour qui revient en arrière dans l'historique quand on arrive de la page qu'il désigne (la liste des chantiers :
// on la retrouve à sa position) ou d'un écran qui n'a pas d'adresse à lui (les résultats de la recherche, ouverte par-dessus
// n'importe quelle page) : on retrouve ses résultats tels qu'on les a quittés. Sinon (lien ouvert seul), il mène à href. marque : clé posée dans sessionStorage avant de revenir, que
// l'écran retrouvé lit (la recherche se rouvre avec son texte).
export function RondRetour({ href, label, marque }: { href: string; label: string; marque?: string }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      aria-label={`Retour à ${label}`}
      title={`Retour à ${label}`}
      className={rondClass({ variante: "flottant" })}
      onClick={(event) => {
        let memeSite = false;
        try {
          memeSite = Boolean(document.referrer) && new URL(document.referrer).origin === window.location.origin;
        } catch {
          memeSite = false;
        }
        // Venu de la page que désigne le rond (la liste des chantiers, par exemple) : un vrai retour, la position est gardée.
        if (window.history.length > 1 && (memeSite || vientDe(href))) {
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
