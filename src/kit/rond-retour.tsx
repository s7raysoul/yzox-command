"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { rondClass } from "./bouton";

// Rond retour qui revient en arrière dans l'historique quand on arrive d'un écran qui n'a pas d'adresse à lui (les résultats
// de la recherche, ouverte par-dessus n'importe quelle page) : on retrouve ses résultats tels qu'on les a quittés. Sans page
// précédente de l'application (lien ouvert seul), il mène à href. marque : clé posée dans sessionStorage avant de revenir, que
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
        if (window.history.length > 1 && memeSite) {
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
