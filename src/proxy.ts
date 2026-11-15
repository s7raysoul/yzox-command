import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Chemins accessibles sans session, comparés exactement : chacun vérifie lui-même son accès (jeton du flux .ics).
// Le manifeste et le service worker des alertes ne contiennent rien de privé ; le navigateur les charge sans cookies
// ou refuse une redirection.
const PUBLIC_PATHS = new Set(["/api/agenda.ics", "/manifest.webmanifest", "/sw.js"]);

// /auth/… : arrivée depuis un lien d'invitation, avant toute session (le jeton du lien fait office d'accès).
// /devis/accepter/… : le client accepte un devis depuis le lien de l'e-mail, sans compte (le jeton du lien fait office d'accès).
// /ambiance/… : photos d'illustration de cette page publique (déjà exclues par l'extension, gardées si le format change).
function isPublicPath(pathname: string) {
  return PUBLIC_PATHS.has(pathname) || pathname.startsWith("/auth/") || pathname.startsWith("/devis/accepter/") || pathname.startsWith("/ambiance/");
}

// Pages de développement (pièces v4) : en production, un vrai 404, avant tout rendu (la page seule ne peut plus changer le
// statut une fois l'attente de la coque envoyée).
const DEV_ONLY = /^\/kit(-plein-ecran)?(\/|$)/;

// Rafraîchit la session Supabase à chaque requête et redirige les visiteurs non connectés.
export async function proxy(request: NextRequest) {
  if (process.env.NODE_ENV === "production" && DEV_ONLY.test(request.nextUrl.pathname)) {
    return NextResponse.rewrite(new URL("/_introuvable", request.url));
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
  // Exclut aussi les fonctions Netlify (/.netlify/…) : elles ont leur propre protection (JOB_SECRET).
  matcher: ["/((?!_next/static|_next/image|\\.netlify/|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
