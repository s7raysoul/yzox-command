import type { MetadataRoute } from "next";
import { NOM_APPLICATION } from "@/brand/nom";

// Application installable (écran d'accueil, plein écran) ; pas de mode hors connexion. Couleurs : le fond v4 du jour
// (--fond, globals.css), celui des pages sans coque ; l'icône est la tuile verte au signe blanc.
export default function manifest(): MetadataRoute.Manifest {
  return {
    // Identité stable de l'application installée, même si start_url change un jour.
    id: "/",
    name: NOM_APPLICATION,
    short_name: NOM_APPLICATION,
    description: "Veille des mises à l'enquête et appels d'offres en Suisse romande",
    lang: "fr-CH",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#edf1f0",
    theme_color: "#edf1f0",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Appui long sur l'icône de l'application : les gestes du matin et le devis sur plans.
    shortcuts: [
      { name: "Trier les chantiers", short_name: "Tri", url: "/tri", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Nouveau devis", short_name: "Devis", url: "/devis/nouveau", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "À valider", short_name: "À valider", url: "/a-valider", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
