import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { cheminDevis, ENTETE_ESPACE_CLIENT, ICONE_D_OFFICE, LIEN_INTROUVABLE } from "@/lib/chemins-client";

// Chemins accessibles sans session, comparés exactement : chacun vérifie lui-même son accès (jeton du flux .ics).
// Le manifeste et le service worker des alertes ne contiennent rien de privé ; le navigateur les charge sans cookies
// ou refuse une redirection.
const PUBLIC_PATHS = new Set(["/api/agenda.ics", "/manifest.webmanifest", "/sw.js"]);

// /auth/… : arrivée depuis un lien d'invitation, avant toute session (le jeton du lien fait office d'accès).
// /devis/accepter/<jeton>… : le client accepte un devis depuis le lien de l'e-mail, sans compte (le jeton du lien fait office
// d'accès) ; traité plus haut dans proxy(), avec toutes les adresses sous /devis (cheminDevis).
// /ambiance/… : photos d'illustration de cette page publique (déjà exclues par l'extension, gardées si le format change).
function isPublicPath(pathname: string) {
  return PUBLIC_PATHS.has(pathname) || pathname.startsWith("/auth/") || pathname.startsWith("/ambiance/");
}

// Pages de développement (pièces v4) : en production, un vrai 404, avant tout rendu (la page seule ne peut plus changer le
// statut une fois l'attente de la coque envoyée).
const DEV_ONLY = /^\/kit(-plein-ecran)?(\/|$)/;

// Rafraîchit la session Supabase à chaque requête et redirige les visiteurs non connectés.
export async function proxy(request: NextRequest) {
  // Marque des pages du client : jamais reçue du dehors, effacée avant tout autre traitement (y compris le retour de /kit).
  request.headers.delete(ENTETE_ESPACE_CLIENT);
  const { pathname } = request.nextUrl;
  if (process.env.NODE_ENV === "production" && DEV_ONLY.test(pathname)) {
    return NextResponse.rewrite(new URL("/_introuvable", request.url), { request });
  }
  // Icônes demandées d'office par le navigateur quand une page n'en déclare pas (page d'un devis dont l'entreprise n'a pas
  // de logo) : réponse vide, jamais la page introuvable de l'outil.
  if (ICONE_D_OFFICE.test(pathname)) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "public, max-age=86400" } });
  }
  // Pages du client (toute adresse sous /devis, sauf la page de l'équipe /devis/nouveau) : marquées pour que la page
  // introuvable générale, glissée par Next dans chaque page, y soit la page neutre du client.
  const devis = cheminDevis(pathname);
  if (devis.type !== "hors-devis" && devis.type !== "equipe") request.headers.set(ENTETE_ESPACE_CLIENT, "1");
  // Adresse mal recopiée sous /devis (quelle que soit la casse, avec ou sans session) : la page neutre du client, en 404,
  // jamais la connexion ni la page introuvable de l'outil. Réécriture vers une adresse fixe qui ne correspond à aucune route :
  // elle ne peut atteindre aucune page de l'équipe, la page neutre ne lit ni session ni donnée, et Next la sert dans un
  // document complet (langue, titre). Le proxy ne lit ni base ni secret : décidé sur la seule forme de l'adresse.
  if (devis.type === "lien-introuvable") {
    return NextResponse.rewrite(new URL(LIEN_INTROUVABLE, request.url), { request });
  }
  // Lien de devis bien formé (page, PDF, balise de consultation, icône) : chacun vérifie lui-même son jeton ; le client n'a
  // pas de session à rafraîchir. Laissé passer avant la connexion : aucune lecture, aucune variable de base nécessaire. Un
  // jeton inconnu reçoit de la page elle-même la page neutre (src/app/devis/accepter/[token]/page.tsx).
  if (devis.type === "page-devis" || devis.type === "fichier-devis") {
    return NextResponse.next({ request });
  }
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  const { data } = await supabase.auth.getClaims();
  if (isPublicPath(request.nextUrl.pathname)) {
    return response;
  }
  const isLoggedIn = Boolean(data?.claims);
  const isLoginPage = request.nextUrl.pathname.startsWith("/login");

  if (!isLoggedIn && !isLoginPage) {
    return redirectKeepingCookies(request, response, "/login");
  }
  if (isLoggedIn && isLoginPage) {
    return redirectKeepingCookies(request, response, "/");
  }
  return response;
}

function redirectKeepingCookies(request: NextRequest, from: NextResponse, path: string) {
  const redirect = NextResponse.redirect(new URL(path, request.url));
  for (const cookie of from.cookies.getAll()) {
    redirect.cookies.set(cookie);
  }
  return redirect;
}

export const config = {
  // Exclut aussi les fonctions Netlify (/.netlify/…) : elles ont leur propre protection (JOB_SECRET). Les images sont exclues,
  // sauf sous /devis (quelle que soit la casse : « /Devis/logo.png » mène aussi à la page neutre du client) et les icônes
  // demandées d'office par l'iPhone (/apple-touch-icon….png : réponse vide). /apple-icon.png (l'équipe) reste un fichier.
  matcher: ["/((?!_next/static|_next/image|\\.netlify/|(?![dD][eE][vV][iI][sS]|apple-touch-icon).*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
