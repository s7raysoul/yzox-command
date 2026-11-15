import type { Metadata, Viewport } from "next";
import { Instrument_Sans } from "next/font/google";
import "./globals.css";
import { NOM_APPLICATION } from "@/brand/nom";

// Instrument Sans : la police de l'espace client (figée) et des pages sans coque. La coque v4 pose Figtree par-dessus
// ((app)/layout.tsx, src/kit/police.ts), chargée seulement dans les pages de l'équipe.
const instrumentSans = Instrument_Sans({
  variable: "--font-instrument",
  subsets: ["latin", "latin-ext"],
  axes: ["wdth"],
});

export const metadata: Metadata = {
  title: NOM_APPLICATION,
  description: "Veille des mises à l'enquête et appels d'offres en Suisse romande",
  // Ajoutée à l'écran d'accueil de l'iPhone : plein écran, nom court sous l'icône (apple-icon.png).
  appleWebApp: {
    capable: true,
    title: NOM_APPLICATION,
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  // Barre d'onglets du téléphone : le contenu peut aller sous la zone de sécurité (env(safe-area-inset-bottom)).
  viewportFit: "cover",
  // Pages sans coque (connexion, mot de passe, introuvable) : le fond v4 du jour et du soir. La coque pose le sien selon le
  // réglage d'Affichage ((app)/layout.tsx), l'espace client garde celui de v3.3.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#edf1f0" },
    { media: "(prefers-color-scheme: dark)", color: "#0a1013" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr-CH" className={`${instrumentSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
