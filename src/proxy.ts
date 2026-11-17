import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { CHEMIN_VERIFICATION, cheminDevis, ENTETE_ESPACE_CLIENT, ICONE_D_OFFICE, LIEN_INTROUVABLE, ROBOTS_CLIENT } from "@/lib/chemins-client";
import { espaceDesEntetes } from "@/lib/hotes";
import { connexionVers, ENTETE_ADRESSE, estLaConnexion, PARAM_SESSION, PARAM_VERS, sessionRefusee, versSur } from "@/lib/apres-connexion";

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

// Images (fichiers de public/ et images sous /devis) : les mêmes extensions que le filtre du bas.
const IMAGE = /\.(?:svg|png|jpg|jpeg|gif|webp)$/;

/** Sur un hôte client, toute réponse : jamais indexée, page neutre comprise. */
const NON_INDEXE = "noindex, nofollow";

// Rafraîchit la session Supabase à chaque requête et redirige les visiteurs non connectés.
export async function proxy(request: NextRequest) {
  // Marque des pages du client : jamais reçue du dehors, effacée avant tout autre traitement (y compris le retour de /kit).
  request.headers.delete(ENTETE_ESPACE_CLIENT);
  // L'adresse demandée (pour requireUser) : jamais reçue du dehors, posée plus bas pour les seules pages de l'outil.
  request.headers.delete(ENTETE_ADRESSE);
  const { pathname } = request.nextUrl;
  // Adresse des devis d'une entreprise (src/lib/hotes.ts) : le lien du devis et rien d'autre, avant toute autre règle.
  // Hôte lu dans host et dans chaque valeur de x-forwarded-host : l'application seulement si toutes le disent.
  if (espaceDesEntetes(request.headers).type === "client") return proxyClient(request, pathname);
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
  // Vérification d'une adresse des devis : réponse signée, sans session ni base (src/app/verification-adresse-devis).
  if (pathname === CHEMIN_VERIFICATION) return NextResponse.next({ request });
  // Images de public/ : vues par le proxy pour les seuls hôtes client ; ici servies comme avant, sans session.
  if (IMAGE.test(pathname)) return NextResponse.next({ request });
  // requireUser ne connaît pas l'adresse : elle la lit ici, pour y ramener après une session refusée (triée par versSur).
  request.headers.set(ENTETE_ADRESSE, `${pathname}${request.nextUrl.search}`);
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
  // La même règle que versSur (estLaConnexion) : « /login. », « /loginx » ne sont pas la connexion.
  const isLoginPage = estLaConnexion(request.nextUrl.pathname);

  // Sans session : la connexion, avec l'adresse demandée quand elle est sûre (versSur), pour y arriver une fois connecté.
  if (!isLoggedIn && !isLoginPage) {
    return redirectKeepingCookies(request, response, connexionVers(`${request.nextUrl.pathname}${request.nextUrl.search}`));
  }
  // Jeton cru valable mais session refusée par le serveur de connexion (requireUser) : la connexion s'affiche, sans boucle. Le
  // marqueur ne ferme aucune session : un lien venu d'ailleurs ne fait que montrer cette page.
  if (isLoggedIn && isLoginPage && sessionRefusee(request.nextUrl.searchParams.get(PARAM_SESSION))) {
    return response;
  }
  // Déjà connecté sur la connexion : là où l'on allait (même tri ; jamais la connexion elle-même, donc pas de boucle).
  if (isLoggedIn && isLoginPage) {
    return redirectKeepingCookies(request, response, versSur(request.nextUrl.searchParams.get(PARAM_VERS)));
  }
  return response;
}

/**
 * Hôte client (adresse des devis d'une entreprise) : seuls le lien d'un devis, ses fichiers et la vérification de l'adresse
 * passent ; tout le reste (accueil, connexion, /auth, /api, manifeste, service worker, images de public/, pages de l'équipe)
 * reçoit la page neutre du client. Aucun appel à Supabase : aucun cookie de session n'est lu ni posé. La page et ses fichiers
 * vérifient ensuite que le devis appartient bien à l'entreprise de ce domaine (src/quotes/adresse-des-devis.ts).
 */
function proxyClient(request: NextRequest, pathname: string) {
  request.headers.set(ENTETE_ESPACE_CLIENT, "1");
  let reponse: NextResponse;
  if (pathname === "/robots.txt") {
    reponse = new NextResponse(ROBOTS_CLIENT, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
  } else if (ICONE_D_OFFICE.test(pathname)) {
    reponse = new NextResponse(null, { status: 404, headers: { "Cache-Control": "public, max-age=86400" } });
  } else {
    const devis = cheminDevis(pathname);
    reponse =
      devis.type === "page-devis" || devis.type === "fichier-devis" || pathname === CHEMIN_VERIFICATION
        ? NextResponse.next({ request })
        : NextResponse.rewrite(new URL(LIEN_INTROUVABLE, request.url), { request });
  }
  reponse.headers.set("X-Robots-Tag", NON_INDEXE);
  return reponse;
}

function redirectKeepingCookies(request: NextRequest, from: NextResponse, path: string) {
  const redirect = NextResponse.redirect(new URL(path, request.url));
  for (const cookie of from.cookies.getAll()) {
    redirect.cookies.set(cookie);
  }
  return redirect;
}

export const config = {
  // Exclut les fichiers de Next et les fonctions Netlify (/.netlify/… : elles ont leur propre protection, JOB_SECRET), et les
  // seules photos d'ambiance (/ambiance/x.jpg : la page du client les montre, rien d'Erigo). Toutes les autres images passent
  // par le proxy : sur un hôte client, l'icône et le logo de l'outil (public/) n'y sont jamais servis ; sur un hôte de
  // l'application, elles sont servies comme avant, sans session. Sous /devis (quelle que soit la casse), une image mène à
  // la page neutre du client ; les icônes demandées d'office par l'iPhone (/apple-touch-icon….png) reçoivent une réponse vide.
  matcher: ["/((?!_next/static|_next/image|\\.netlify/|ambiance/[^/]+\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
