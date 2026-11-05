import type { Metadata, Viewport } from "next";
import { Instrument_Sans } from "next/font/google";
import "./globals.css";

// Une seule famille, variable en graisse et en largeur (titres légèrement condensés).
const instrumentSans = Instrument_Sans({
  variable: "--font-instrument",
  subsets: ["latin", "latin-ext"],
  axes: ["wdth"],
});

export const metadata: Metadata = {
  title: "Yzox Command",
  description: "Veille des mises à l'enquête et appels d'offres en Suisse romande",
  // Ajoutée à l'écran d'accueil de l'iPhone : plein écran, nom court sous l'icône (apple-icon.png).
  appleWebApp: {
    capable: true,
    title: "Yzox",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  // Barre d'onglets du téléphone : le contenu peut aller sous la zone de sécurité (env(safe-area-inset-bottom)).
  viewportFit: "cover",
  // Pages sans coque (connexion, mot de passe, introuvable) : le papier du tirage et de la nuit. La coque pose la sienne selon
  // le réglage d'Affichage ((app)/layout.tsx), l'espace client garde celle de v3.3.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafc" },
    { media: "(prefers-color-scheme: dark)", color: "#0e0f13" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr-CH" className={`${instrumentSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
