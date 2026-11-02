import { ViewTransition } from "react";

/**
 * Contenu d'une page qui entre en fondu (120 ms, opacité seule) quand il remplace son squelette (« Suspense reveal » du guide
 * Next) ; aucune autre transition ne l'anime (default="none"). Instantané avec la réduction des animations (globals.css).
 */
export function Revele({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="revele" default="none">
      {children}
    </ViewTransition>
  );
}

/**
 * Squelette propre à un segment (Tri, À valider, Suivi, Chantier signé) qui sort en fondu pendant que le contenu entre.
 * Jamais autour de (app)/loading.tsx : il sert aussi aux pages sans Revele, et sa sortie se superposerait à leur contenu.
 */
export function SqueletteSortie({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition exit="squelette" default="none">
      {children}
    </ViewTransition>
  );
}
