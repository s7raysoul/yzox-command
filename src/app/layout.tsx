import type { Viewport } from "next";
import { Instrument_Sans } from "next/font/google";
import "./globals.css";
import { headers } from "next/headers";
import { COULEURS_OUTIL } from "@/brand/metadonnees";
import { ENTETE_ESPACE_CLIENT } from "@/lib/chemins-client";
import { VIEWPORT_CLIENT } from "./devis/tete-client";

// Instrument Sans : la police de l'espace client (figée) et des pages sans coque. La coque v4 pose Figtree par-dessus
// ((app)/layout.tsx, src/kit/police.ts), chargée seulement dans les pages de l'équipe.
const instrumentSans = Instrument_Sans({
  variable: "--font-instrument",
  subsets: ["latin", "latin-ext"],
  axes: ["wdth"],
});

// Aucune métadonnée de l'outil ici (titre, description, icône, manifeste, nom d'écran d'accueil) : cette mise en page
// enveloppe aussi les pages du client, qui ne doivent rien montrer d'Erigo. Les pages de l'équipe les posent elles-mêmes
// (src/brand/metadonnees.ts) ; les pages du client posent les leurs, à l'image de l'entreprise du devis.

/**
 * Barre d'onglets du téléphone : le contenu peut aller sous la zone de sécurité (env(safe-area-inset-bottom)). Couleur de la
 * barre du navigateur des pages sans coque (connexion, mot de passe, introuvable) : le fond v4 du jour et du soir ; la page
 * neutre du client (en-tête posé par le proxy sous /devis) prend celle des pages du client. La coque pose la sienne selon le
 * réglage d'Affichage ((app)/layout.tsx) ; chaque page du client pose celle de v3.3 (src/app/devis/tete-client.ts).
 */
export async function generateViewport(): Promise<Viewport> {
  const client = Boolean((await headers()).get(ENTETE_ESPACE_CLIENT));
  return { viewportFit: "cover", themeColor: client ? VIEWPORT_CLIENT.themeColor : COULEURS_OUTIL };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr-CH" className={`${instrumentSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">{children}</body>
    </html>
  );
}
