import type { NextConfig } from "next";

// Cache Components désactivé : application interne où chaque page dépend de
// l'utilisateur connecté, le rendu dynamique classique suffit.
const nextConfig: NextConfig = {
  // Indicateur « N » de développement masqué : il recouvrait le menu du compte (les erreurs restent affichées).
  devIndicators: false,
  // Lot 3 de la v4 : la liste des chantiers par étape et la page d'un chantier remplacent l'ancienne liste et l'ancienne fiche.
  // Les anciennes adresses (e-mails, notifications, calendrier, anciens écrans) mènent aux nouvelles, requête comprise ; le
  // fragment (#dossier) suit dans le navigateur. Reste sur l'ancien écran, tant qu'elle n'existe que là : la fiche complète (?fiche=complete : dossier d'appel d'offres et aide
  // au chiffrage, ouverts depuis la nouvelle page). Les sous-pages (/contact, /offre/…) ne bougent pas.
  // Lot 11 (une décision par entreprise) : l'ancien Tri ne décide plus ; /tri mène à Nouveau. /tri/courrier reste.
  async redirects() {
    return [
      {
        source: "/tri",
        destination: "/chantiers?etape=nouveau",
        permanent: false,
      },
      {
        source: "/projets",
        destination: "/chantiers",
        permanent: false,
        missing: [
          { type: "query", key: "q" },
          { type: "query", key: "commune" },
        ],
      },
      // Lot 7a : la recherche dans l'ancienne liste (?q=, ?commune=) mène à l'écran Chercher, qui cherche sur la page même. Les
      // autres valeurs de l'adresse suivent (Next les recopie) ; Chercher ne lit que q.
      {
        source: "/projets",
        destination: "/chercher",
        permanent: false,
        has: [{ type: "query", key: "q" }],
      },
      // Une commune avec son canton : sa liste dans Chantiers (chantiers_page p_commune p_canton) ; sans canton, Chercher.
      {
        source: "/projets",
        destination: "/chantiers",
        permanent: false,
        has: [
          { type: "query", key: "commune" },
          { type: "query", key: "canton" },
        ],
        missing: [{ type: "query", key: "q" }],
      },
      {
        source: "/projets",
        destination: "/chercher?q=:commune",
        permanent: false,
        has: [{ type: "query", key: "commune", value: "(?<commune>.+)" }],
        missing: [{ type: "query", key: "q" }],
      },
      {
        source: "/projets/:id",
        destination: "/chantiers/:id",
        permanent: false,
        missing: [{ type: "query", key: "fiche" }],
      },
    ];
  },
  // Hôtes de l'application figés au build (src/lib/hotes.ts) : le proxy les connaît même s'il tourne là où les variables
  // du site ne sont pas lues ; la valeur lue à l'exécution passe d'abord. SITE_NAME : nom Netlify du site, fourni au build.
  env: {
    BUILD_APP_URL: process.env.APP_URL ?? "",
    BUILD_APP_HOSTS: process.env.APP_HOSTS ?? "",
    BUILD_SITE_NAME: process.env.SITE_NAME ?? "",
  },
  // Seules les photos d'ambiance de la page du client passent par l'optimiseur d'images (/_next/image, que le proxy ne voit
  // pas) : sur l'adresse des devis d'une entreprise, /_next/image?url=/icon.png ne doit pas servir l'icône de l'outil.
  images: {
    localPatterns: [{ pathname: "/ambiance/**", search: "" }],
  },
  experimental: {
    // Le proxy (session) met en mémoire le corps des requêtes : il doit accepter les dossiers d'appel d'offres (50 Mo max).
    proxyClientMaxBodySize: "60mb",
    // Pas de cache Turbopack entre deux builds : restauré par Netlify, il a rendu la feuille de style d'une version
    // précédente (le chargeur @tailwindcss/turbopack ne l'invalidait pas quand globals.css changeait).
    turbopackFileSystemCacheForBuild: false,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
