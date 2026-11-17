import assert from "node:assert/strict";
import { test } from "node:test";
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { utilisateurOuConnexion } from "@/lib/auth";
import { ENTETE_ADRESSE } from "@/lib/apres-connexion";
import { proxy } from "./proxy";

// La boucle requireUser ↔ proxy, fermée : le proxy croit le jeton valable (getClaims), le serveur de connexion refuse la session
// (getUser). Une seule redirection, vers la connexion marquée, qui s'affiche. Faux serveur de connexion : aucun réseau réel.

const URL_BASE = "http://127.0.0.1:54321";
const VARIABLES = { NEXT_PUBLIC_SUPABASE_URL: URL_BASE, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "cle-publique-essai", APP_URL: "https://app.exemple.ch", APP_HOSTS: undefined, SITE_NAME: "yzox-command" };

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const maintenant = Math.floor(Date.now() / 1000);
const USER = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "essai@exemple.invalid", app_metadata: {}, user_metadata: {}, created_at: "2026-11-01T00:00:00Z" };
// Un jeton encore valable une heure (le proxy le croit) ; signature d'essai.
const JETON = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: USER.id, aud: "authenticated", role: "authenticated", exp: maintenant + 3600, iat: maintenant })}.c2lnbmF0dXJlLWVzc2Fp`;
const COOKIE = `sb-127-auth-token=base64-${b64({ access_token: JETON, refresh_token: "essai", expires_at: maintenant + 3600, expires_in: 3600, token_type: "bearer", user: USER })}`;

async function avec<T>(faire: () => Promise<T>): Promise<T> {
  const avant = Object.fromEntries(Object.keys(VARIABLES).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(VARIABLES)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  const fetchAvant = globalThis.fetch;
  // Le proxy vérifie un jeton HS256 auprès du serveur (getClaims se rabat sur getUser) : le faux serveur l'accepte, comme
  // getClaims accepte sur place un jeton signé encore valable en production.
  globalThis.fetch = (async (entree: string | URL | Request) => {
    const adresse = String(entree instanceof Request ? entree.url : entree);
    assert.ok(adresse.startsWith(`${URL_BASE}/auth/v1/user`), adresse);
    return new Response(JSON.stringify(USER), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  try {
    return await faire();
  } finally {
    globalThis.fetch = fetchAvant;
    for (const [k, v] of Object.entries(avant)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
}

const requete = (chemin: string, entetes: Record<string, string> = {}) =>
  new NextRequest(`https://app.exemple.ch${chemin}`, { headers: { host: "app.exemple.ch", cookie: COOKIE, ...entetes } });

/** La destination d'un redirect() de Next (l'erreur qu'il lève). */
async function destination(faire: () => Promise<unknown>): Promise<string> {
  try {
    await faire();
  } catch (e) {
    const digest = (e as { digest?: string }).digest ?? "";
    assert.ok(digest.startsWith("NEXT_REDIRECT;"), digest);
    return digest.split(";")[2];
  }
  assert.fail("aucune redirection");
}

const refuse = (error: unknown) => ({ auth: { getUser: async () => ({ data: { user: null }, error }) } }) as never;

test("session refusée par le serveur de connexion : une seule redirection, vers la connexion marquée, qui s'affiche (pas de boucle)", async () => {
  await avec(async () => {
    // 1. La page (requireUser) : getUser refuse (compte supprimé, session révoquée) → la connexion marquée, l'adresse gardée.
    const vers = await destination(() => utilisateurOuConnexion(refuse(new AuthApiError("User from sub claim in JWT does not exist", 403, "user_not_found")), "/tour"));
    assert.equal(vers, "/login?session=refusee&vers=%2Ftour");
    // 2. Le proxy croit encore le jeton : la connexion marquée s'affiche, aucune redirection de plus.
    const connexion = await proxy(requete(vers));
    assert.equal(connexion.headers.get("location"), null);
    assert.equal(connexion.status, 200);
    // Avant : la connexion non marquée renvoyait à l'adresse demandée, la page renvoyait à la connexion… (la boucle).
    const ancienne = await proxy(requete("/login?vers=%2Ftour"));
    assert.equal(new URL(ancienne.headers.get("location")!).pathname, "/tour");
  });
});

test("panne passagère du serveur de connexion : « indisponible », la session n'est pas fermée, l'adresse est gardée pour « Réessayer »", async () => {
  await avec(async () => {
    const vers = await destination(() => utilisateurOuConnexion(refuse(new AuthRetryableFetchError("fetch failed", 0)), "/chantiers?etape=devis"));
    assert.equal(vers, "/login?session=indisponible&vers=%2Fchantiers%3Fetape%3Ddevis");
    const connexion = await proxy(requete(vers));
    assert.equal(connexion.headers.get("location"), null);
    // Aucun cookie de session effacé : réessayer suffit quand le serveur répond de nouveau.
    assert.doesNotMatch(connexion.headers.get("set-cookie") ?? "", /sb-127-auth-token=;|Max-Age=0/);
  });
});

test("l'adresse gardée vient du proxy seulement : un en-tête reçu du dehors est remplacé ; une adresse hostile ne suit pas", async () => {
  await avec(async () => {
    const reponse = await proxy(requete("/tour?x=1", { [ENTETE_ADRESSE]: "//autre.ch" }));
    assert.equal(reponse.headers.get("x-middleware-request-" + ENTETE_ADRESSE), "/tour?x=1");
    assert.equal(await destination(() => utilisateurOuConnexion(refuse(new AuthApiError("Session not found", 403, "session_not_found")), "//autre.ch")), "/login?session=refusee");
    assert.equal(await destination(() => utilisateurOuConnexion(refuse(null), null)), "/login?session=refusee");
  });
});

test("un lien venu d'ailleurs vers la connexion marquée ne ferme aucune session : il montre la page, rien de plus", async () => {
  await avec(async () => {
    for (const marque of ["refusee", "indisponible"]) {
      const reponse = await proxy(requete(`/login?session=${marque}`));
      assert.equal(reponse.headers.get("location"), null);
      assert.equal(reponse.headers.get("set-cookie"), null, "aucun cookie touché");
    }
    // Un marqueur inconnu : la connexion n'est pas affichée à une personne connectée (renvoi à l'accueil, comme avant).
    const inconnu = await proxy(requete("/login?session=autre"));
    assert.equal(new URL(inconnu.headers.get("location")!).pathname, "/");
    // Une session acceptée par getUser : l'utilisateur, aucune redirection.
    const user = await utilisateurOuConnexion({ auth: { getUser: async () => ({ data: { user: USER }, error: null }) } } as never, "/tour");
    assert.equal(user.id, USER.id);
  });
});
