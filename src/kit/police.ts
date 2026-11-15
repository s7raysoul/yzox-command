import { Figtree } from "next/font/google";

// Figtree, auto-hébergée par next/font (téléchargée à la construction, servie par l'application) : la police de la coque v4.
// Zéro normal, sans barre ni point. Chargée par (app)/layout.tsx seulement : l'espace client ne la télécharge jamais.
export const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});
