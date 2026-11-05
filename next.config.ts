import type { NextConfig } from "next";

// Cache Components désactivé : application interne où chaque page dépend de
// l'utilisateur connecté, le rendu dynamique classique suffit.
const nextConfig: NextConfig = {
  // Indicateur « N » de développement masqué : il recouvrait le menu du compte (les erreurs restent affichées).
  devIndicators: false,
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
