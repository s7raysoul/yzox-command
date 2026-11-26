import type { NextConfig } from "next";

// En-têtes de sécurité de toutes les réponses (pages, API, manifeste, service worker, fichiers de public/).
// - Aucune page ne peut être encadrée par un autre site (clickjacking) : X-Frame-Options pour les anciens
//   navigateurs, frame-ancestors pour les autres. L'application n'encadre aucune de ses propres pages.
// - La CSP ne contient volontairement que frame-ancestors : script-src, img-src, etc. restent ouverts tant qu'une
//   politique complète n'a pas été essayée sur la page client du devis (vue aérienne geo.admin.ch, signature, PDF).
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
];

// Cache Components désactivé : application interne où chaque page dépend de
// l'utilisateur connecté, le rendu dynamique classique suffit.
const nextConfig: NextConfig = {
  // Indicateur « N » de développement masqué : il recouvrait le menu du compte (les erreurs restent affichées).
  devIndicators: false,
  // Aucun renvoi ici : ceux de next.config.ts passent avant le proxy, donc aussi sur l'adresse des devis d'un client, où ils
  // montreraient l'outil. Les anciennes adresses (/tri, /projets, /projets/{id}…) sont des pages qui renvoient, après le proxy
  // (src/lib/renvois.ts).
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
  // Pas d'en-tête « x-powered-by: Next.js ».
  poweredByHeader: false,
  // Les en-têtes valent pour toutes les adresses, y compris celle des devis d'un client : ils ne montrent rien de l'outil.
  // La page du devis d'un client porte son jeton dans l'adresse : elle ne donne aucun référent aux sites où elle mène
  // (la dernière règle qui correspond l'emporte pour une même clé).
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/devis/accepter/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
  experimental: {
    // Le proxy (session) garde en mémoire le corps de chaque requête, jusqu'à cette taille, avant même de vérifier la session.
    // Aucun fichier ne passe par le serveur : dossiers, plans, listes de prix, attestations et logos partent du navigateur
    // droit dans le stockage Supabase, seul leur chemin suit. Le plus gros corps qui traverse le proxy est celui d'une action
    // serveur, que Next refuse au-delà de 1 Mo (serverActions.bodySizeLimit, non réglé) ; 2 Mo laisse de la marge sans
    // tronquer une action. Au-delà, le proxy ne garde que le début et Next l'écrit au journal.
    proxyClientMaxBodySize: "2mb",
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
