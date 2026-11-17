import type { MetadataRoute } from "next";
import { DESCRIPTION_OUTIL } from "@/brand/metadonnees";
import { NOM_APPLICATION } from "@/brand/nom";

// Manifeste de l'application installable (écran d'accueil, plein écran ; pas de mode hors connexion), servi par une route
// à la même adresse que l'ancien src/app/manifest.ts : une application déjà installée garde son identité (même adresse, même
// id, même start_url, même scope). Une route, et non le fichier manifest.ts : Next poserait sinon le lien du manifeste sur
// toutes les pages, y compris celles du client ; il n'est déclaré que par les pages de l'équipe (src/brand/metadonnees.ts).
// Couleurs : le fond v4 du jour (--fond, globals.css) ; l'icône est la tuile verte au signe blanc.
// Mise en cache courte avec revalidation, comme l'ancien manifest.ts : un changement de nom ou de couleurs arrive au prochain
// chargement, jamais gardé un an par un téléphone ou un serveur intermédiaire.
export const dynamic = "force-dynamic";

const MANIFESTE: MetadataRoute.Manifest = {
  // Identité stable de l'application installée, même si start_url change un jour.
  id: "/",
  name: NOM_APPLICATION,
  short_name: NOM_APPLICATION,
  description: DESCRIPTION_OUTIL,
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
    { name: "Faire le tour", short_name: "Tour", url: "/tour", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    { name: "Nouveau devis", short_name: "Devis", url: "/chantiers/devis/nouveau", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    { name: "Vos lettres et offres", short_name: "Lettres", url: "/lettres-et-offres", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
  ],
};

export function GET() {
  return new Response(JSON.stringify(MANIFESTE), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=0, must-revalidate" } });
}
