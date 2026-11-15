import type { Metadata, Viewport } from "next";
import { NOM_APPLICATION } from "./nom";

// L'outil se présente au navigateur (icône d'onglet, icône d'écran d'accueil, manifeste pour l'installer, nom sous l'icône)
// seulement sur les pages de l'équipe : (app)/layout.tsx, connexion, mot de passe, invitation et la page introuvable générale.
// Jamais sur les pages du client (src/app/devis, src/app/apercu), qui portent l'image de l'entreprise du devis : c'est
// pourquoi rien de cela n'est déclaré par la mise en page racine, ni par les fichiers icon.png, apple-icon.png ou manifest.ts
// de src/app (Next les poserait sur toutes les pages). Les images sont servies depuis public/, le manifeste par une route.

export const DESCRIPTION_OUTIL = "Veille des mises à l'enquête et appels d'offres en Suisse romande";

export const METADONNEES_OUTIL = {
  applicationName: NOM_APPLICATION,
  description: DESCRIPTION_OUTIL,
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icon.png", sizes: "512x512", type: "image/png" }],
    apple: [{ url: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  },
  // Ajoutée à l'écran d'accueil de l'iPhone : plein écran, nom court sous l'icône.
  appleWebApp: { capable: true, title: NOM_APPLICATION, statusBarStyle: "default" },
} satisfies Metadata;

/** Barre du navigateur des pages de l'équipe sans coque : le fond v4 du jour et du soir. */
export const COULEURS_OUTIL = [
  { media: "(prefers-color-scheme: light)", color: "#edf1f0" },
  { media: "(prefers-color-scheme: dark)", color: "#0a1013" },
] satisfies Viewport["themeColor"];
