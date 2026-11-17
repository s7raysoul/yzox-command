import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { cheminDevis, ENTETE_ESPACE_CLIENT, ICONE_D_OFFICE, LIEN_INTROUVABLE } from "@/lib/chemins-client";
import { config, proxy } from "./proxy";

// Le proxy lui-même, appelé comme Next l'appelle, sur des chemins qui ne touchent pas la base (adresse et clé lues à l'appel :
// sans cookie de session, la connexion ne fait aucune requête).
process.env.NEXT_PUBLIC_SUPABASE_URL ??= "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??= "cle-d-essai";

/** En-têtes transmis à la page par le proxy (NextResponse.next/rewrite avec { request }). */
function transmis(reponse: Response, nom: string) {
  return reponse.headers.get(`x-middleware-request-${nom}`);
}

test("icônes demandées d'office (/favicon.ico, /apple-touch-icon…) : réponse vide en 404, jamais la page de l'outil", async () => {
  for (const chemin of ["/favicon.ico", "/apple-touch-icon.png", "/apple-touch-icon-precomposed.png", "/apple-touch-icon-120x120.png", "/apple-touch-icon-152x152-precomposed.png"]) {
    const reponse = await proxy(new NextRequest(`http://localhost${chemin}`));
    assert.equal(reponse.status, 404, chemin);
    assert.equal(await reponse.text(), "", chemin);
    assert.equal(reponse.headers.get("x-middleware-rewrite"), null, chemin);
  }
  // L'icône de l'équipe est un fichier de public/, jamais confondu avec elles.
  assert.equal(ICONE_D_OFFICE.test("/apple-icon.png"), false);
  assert.equal(ICONE_D_OFFICE.test("/icon.png"), false);
});

test("adresse mal recopiée sous /devis : réécrite vers la page neutre, marque posée par le proxy (jamais celle reçue)", async () => {
  for (const recue of [null, "0", "outil"]) {
    const requete = new NextRequest("http://localhost/Devis/accepte/abc", recue ? { headers: { [ENTETE_ESPACE_CLIENT]: recue } } : undefined);
    const reponse = await proxy(requete);
    assert.equal(new URL(reponse.headers.get("x-middleware-rewrite")!).pathname, LIEN_INTROUVABLE);
    assert.equal(transmis(reponse, ENTETE_ESPACE_CLIENT), "1");
  }
});

test("hors des pages du client, une marque reçue du dehors est effacée avant tout (y compris /favicon.ico et la connexion)", async () => {
  const reponse = await proxy(new NextRequest("http://localhost/login", { headers: { [ENTETE_ESPACE_CLIENT]: "1" } }));
  assert.equal(transmis(reponse, ENTETE_ESPACE_CLIENT), null);
  assert.doesNotMatch(reponse.headers.get("x-middleware-override-headers") ?? "", new RegExp(`(^|,)${ENTETE_ESPACE_CLIENT}(,|$)`));
});

test("chemins sous /devis : page et fichiers d'un lien bien formé, page de l'équipe, sinon la page neutre", () => {
  const jeton = "A".repeat(43);
  assert.deepEqual(cheminDevis(`/devis/accepter/${jeton}`), { type: "page-devis", jeton });
  for (const fichier of ["pdf", "vue", "icone"]) assert.deepEqual(cheminDevis(`/devis/accepter/${jeton}/${fichier}`), { type: "fichier-devis", jeton });
  assert.deepEqual(cheminDevis("/devis/nouveau"), { type: "equipe" });
  for (const faute of ["/devis", "/devis/", "/devis/accepter", "/devis/accepter/abc", `/devis/accepter/${jeton}/autre`, `/devis/accepter/${jeton}/pdf/x`, "/devis/accepte/abc", "/Devis/accepter/abc", "/DEVIS", "/devis-accepter/abc", "/devisx", "/Devis/nouveau", "/devis/nouveau/x", "/devis/x.png"]) {
    assert.deepEqual(cheminDevis(faute), { type: "lien-introuvable" }, faute);
  }
  for (const autre of ["/", "/login", "/entreprises/x/devis/y", "/apercu/devis/x", "/api/devis/x/pdf", "/tri"]) {
    assert.deepEqual(cheminDevis(autre), { type: "hors-devis" }, autre);
  }
});

test("lien de devis bien formé : laissé passer sans exception, sans aucune variable de base ni lecture (ni secret, ni réseau)", async () => {
  const jeton = "Ab9_-".repeat(8) + "xyz";
  const gardees = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, cle: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, secret: process.env.SUPABASE_SECRET_KEY };
  const fetchAvant = globalThis.fetch;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  delete process.env.SUPABASE_SECRET_KEY;
  let lectures = 0;
  globalThis.fetch = (async () => {
    lectures += 1;
    throw new Error("aucune lecture attendue");
  }) as typeof fetch;
  try {
    for (const chemin of [`/devis/accepter/${jeton}`, `/devis/accepter/${jeton}/pdf`, `/devis/accepter/${jeton}/vue`, `/devis/accepter/${jeton}/icone`]) {
      for (const method of ["GET", "POST"]) {
        const reponse = await proxy(new NextRequest(`http://localhost${chemin}`, { method }));
        assert.equal(reponse.status, 200, chemin);
        assert.equal(reponse.headers.get("x-middleware-rewrite"), null, chemin);
        assert.equal(reponse.headers.get("location"), null, chemin);
        assert.equal(transmis(reponse, ENTETE_ESPACE_CLIENT), "1", chemin);
      }
    }
  } finally {
    globalThis.fetch = fetchAvant;
    if (gardees.url !== undefined) process.env.NEXT_PUBLIC_SUPABASE_URL = gardees.url;
    if (gardees.cle !== undefined) process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = gardees.cle;
    if (gardees.secret !== undefined) process.env.SUPABASE_SECRET_KEY = gardees.secret;
  }
  assert.equal(lectures, 0);
});

test("le proxy voit toute adresse sous /devis, images comprises, quelle que soit la casse (filet [[...reste]] jamais atteint)", () => {
  // Le filtre de Next est une expression régulière sur le chemin entier.
  const filtre = new RegExp(`^${config.matcher[0]}$`);
  for (const chemin of ["/devis", "/devis/x", "/Devis/x.png", "/DEVIS/logo.jpg", "/devis/accepter/abc/x.webp", "/devis-x.svg", "/devis/accepter/" + "A".repeat(43) + "/icone"]) {
    assert.ok(filtre.test(chemin), chemin);
  }
  // Les images de l'outil (public/) aussi : sur un hôte client, elles ne doivent jamais être servies. Seules les photos
  // d'ambiance (montrées au client) et les fichiers de Next et de Netlify restent hors du proxy.
  for (const chemin of ["/icon.png", "/apple-icon.png", "/icon-512.png", "/icon-maskable-512.png", "/icon-192.png", "/apple-touch-icon.png"]) {
    assert.ok(filtre.test(chemin), chemin);
  }
  for (const chemin of ["/ambiance/carrelage.jpg", "/_next/static/x.js", "/_next/image", "/.netlify/functions/daily"]) assert.equal(filtre.test(chemin), false, chemin);
});

test("aucun segment dynamique au premier niveau des adresses (il attraperait /_lien-introuvable sans bruit)", () => {
  const app = fileURLToPath(new URL("./app", import.meta.url));
  // Les groupes « (…) » et les emplacements parallèles « @… » ne comptent pas dans l'adresse : leurs dossiers sont aussi au
  // premier niveau. Un dossier intercepté « (.)… », « (..)… », « (...)… » est un nom de premier niveau comme un autre.
  const premierNiveau = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .flatMap((e) => (/^\((?!\.)[^)]*\)$/.test(e.name) || e.name.startsWith("@") ? premierNiveau(join(dir, e.name)) : [e.name]));
  const noms = premierNiveau(app);
  assert.ok(noms.includes("devis") && noms.includes("login"), "les dossiers sont bien lus");
  assert.deepEqual(noms.filter((n) => n.includes("[")), []);
});

test("le proxy n'importe, même indirectement, ni le client à clé secrète ni le secret de la base", () => {
  const src = fileURLToPath(new URL(".", import.meta.url));
  const vus = new Set<string>();
  const resoudre = (de: string, cible: string) => {
    const base = cible.startsWith("@/") ? join(src, cible.slice(2)) : join(src, de, "..", cible);
    for (const fin of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
      const f = base + fin;
      if (/\.tsx?$/.test(f) && existsSync(f)) return f.slice(src.length);
    }
    return null;
  };
  const pile = ["proxy.ts"];
  while (pile.length) {
    const f = pile.pop()!;
    if (vus.has(f)) continue;
    vus.add(f);
    for (const [, cible] of readFileSync(join(src, f), "utf8").matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)) {
      if (cible === "@/lib/supabase/admin") assert.fail(`${f} importe @/lib/supabase/admin`);
      if (!cible.startsWith(".") && !cible.startsWith("@/")) continue;
      const r = resoudre(f, cible);
      if (r) pile.push(r);
    }
  }
  assert.ok(vus.has("lib/chemins-client.ts") && vus.has("quotes/jeton.ts"), "le graphe des imports suit bien les fichiers");
  for (const f of vus) assert.doesNotMatch(readFileSync(join(src, f), "utf8"), /createAdminClient|SUPABASE_SECRET_KEY|supabase\/admin/, f);
});

// Adresse des devis d'une entreprise (hôte client) : APP_URL réglée, tout autre hôte que ceux de l'application ne sert que le
// lien d'un devis. Chaque essai pose ses variables et les remet ensuite.
async function avecVariables<T>(variables: Record<string, string | undefined>, faire: () => Promise<T>) {
  const avant = Object.fromEntries(Object.keys(variables).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(variables)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await faire();
  } finally {
    for (const [k, v] of Object.entries(avant)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const APP = { APP_URL: "https://app.exemple.ch", APP_HOSTS: undefined, SITE_NAME: "yzox-command" };
const JETON = "Ab9_-".repeat(8) + "xyz";
/** Cookie de session Supabase envoyé par erreur sur un hôte client : il ne doit jamais être lu. */
const COOKIE_SESSION = "sb-127-auth-token=base64-eyJhY2Nlc3NfdG9rZW4iOiJ4In0";

/** Requête comme le navigateur l'envoie à l'hôte donné (l'hôte est dans l'adresse et dans l'en-tête host). */
function requeteClient(chemin: string, init: { method?: string; headers?: Record<string, string> } = {}) {
  return new NextRequest(`https://devis.exemple.ch${chemin}`, { method: init.method, headers: { host: "devis.exemple.ch", cookie: COOKIE_SESSION, ...init.headers } });
}

async function sansReseau<T>(faire: () => Promise<T>) {
  const fetchAvant = globalThis.fetch;
  let appels = 0;
  globalThis.fetch = (async () => {
    appels += 1;
    throw new Error("aucun appel attendu");
  }) as typeof fetch;
  try {
    const resultat = await faire();
    assert.equal(appels, 0, "aucun appel à Supabase");
    return resultat;
  } finally {
    globalThis.fetch = fetchAvant;
  }
}

test("hôte client : accueil, connexion, /auth, /api, manifeste, service worker, images de l'outil et pages de l'équipe → page neutre", async () => {
  await avecVariables(APP, () =>
    sansReseau(async () => {
      for (const chemin of ["/", "/login", "/auth/confirm", "/api/agenda.ics", "/manifest.webmanifest", "/sw.js", "/icon.png", "/apple-icon.png", "/icon-512.png", "/icon-192.png", "/devis/nouveau", "/chantiers", "/kit", "/a-valider", "/_lien-introuvable", "/Devis/accepter/abc"]) {
        for (const method of ["GET", "POST"]) {
          const reponse = await proxy(requeteClient(chemin, { method }));
          assert.equal(new URL(reponse.headers.get("x-middleware-rewrite")!).pathname, LIEN_INTROUVABLE, chemin);
          assert.equal(transmis(reponse, ENTETE_ESPACE_CLIENT), "1", chemin);
          assert.equal(reponse.headers.get("x-robots-tag"), "noindex, nofollow", chemin);
          assert.equal(reponse.headers.get("location"), null, chemin);
          assert.equal(reponse.headers.get("set-cookie"), null, chemin);
        }
      }
    }),
  );
});

test("hôte client : les anciennes adresses de l'outil (/tri, /projets, /projets/{id}, fiche complète…) → page neutre, sans renvoi", async () => {
  // Les renvois de ces adresses sont des pages, servies après le proxy : rien dans next.config.ts, qui passerait avant lui.
  const config = (await import("../next.config")).default;
  assert.equal(config.redirects, undefined);
  assert.equal(config.rewrites, undefined);
  const ID = "11111111-1111-4111-8111-111111111111";
  for (const variables of [APP, { APP_URL: "https://app.exemple.ch", APP_HOSTS: "app.exemple.ch, outil.exemple.ch", SITE_NAME: "yzox-command" }]) {
    await avecVariables(variables, () =>
      sansReseau(async () => {
        for (const chemin of ["/tri", "/tri?reserve=1", "/tri/courrier", "/projets", "/projets?commune=", "/projets?q=pompe", "/projets?commune=Lancy&canton=GE", `/projets/${ID}`, `/projets/${ID}?fiche=complete`, `/projets/${ID}/contact`, `/projets/${ID}/offre/${ID}`, "/suivi?devis=x", "/gagne/devis/x", "/entreprises/feuille"]) {
          const reponse = await proxy(requeteClient(chemin));
          assert.equal(new URL(reponse.headers.get("x-middleware-rewrite")!).pathname, LIEN_INTROUVABLE, chemin);
          assert.equal(reponse.headers.get("location"), null, chemin);
          assert.equal(reponse.status, 200, chemin);
        }
      }),
    );
  }
});

test("hôte client : le lien d'un devis, ses fichiers et la vérification de l'adresse passent, sans session ni réseau", async () => {
  await avecVariables(APP, () =>
    sansReseau(async () => {
      for (const chemin of [`/devis/accepter/${JETON}`, `/devis/accepter/${JETON}/pdf`, `/devis/accepter/${JETON}/vue`, `/devis/accepter/${JETON}/icone`, "/verification-adresse-devis"]) {
        for (const method of ["GET", "POST"]) {
          const reponse = await proxy(requeteClient(chemin, { method }));
          assert.equal(reponse.status, 200, chemin);
          assert.equal(reponse.headers.get("x-middleware-rewrite"), null, chemin);
          assert.equal(reponse.headers.get("location"), null, chemin);
          assert.equal(reponse.headers.get("set-cookie"), null, chemin);
          assert.equal(reponse.headers.get("x-robots-tag"), "noindex, nofollow", chemin);
          assert.equal(transmis(reponse, ENTETE_ESPACE_CLIENT), "1", chemin);
        }
      }
    }),
  );
});

test("hôte client : /robots.txt interdit tout, les icônes demandées d'office restent une réponse vide", async () => {
  await avecVariables(APP, () =>
    sansReseau(async () => {
      const robots = await proxy(requeteClient("/robots.txt"));
      assert.equal(robots.status, 200);
      assert.equal(await robots.text(), "User-agent: *\nDisallow: /\n");
      assert.equal(robots.headers.get("x-robots-tag"), "noindex, nofollow");
      const icone = await proxy(requeteClient("/favicon.ico"));
      assert.equal(icone.status, 404);
      assert.equal(await icone.text(), "");
      assert.equal(icone.headers.get("x-robots-tag"), "noindex, nofollow");
    }),
  );
});

test("G2 : x-forwarded-host annoncé par le visiteur sur le domaine d'une entreprise : page neutre, jamais l'application", async () => {
  await avecVariables({ ...APP, NODE_ENV: "production" }, () =>
    sansReseau(async () => {
      for (const annonce of ["yzox-command.netlify.app", "foo.netlify.app", "127.0.0.1", "[::1]", "app.exemple.ch", "", "app.exemple.ch, devis.b.ch"]) {
        for (const chemin of ["/login", "/", "/icon.png", "/manifest.webmanifest"]) {
          const reponse = await proxy(new NextRequest(`https://devis.b.ch${chemin}`, { headers: { host: "devis.b.ch", "x-forwarded-host": annonce } }));
          assert.equal(new URL(reponse.headers.get("x-middleware-rewrite")!).pathname, LIEN_INTROUVABLE, `${annonce} ${chemin}`);
          assert.equal(reponse.headers.get("location"), null, `${annonce} ${chemin}`);
        }
      }
      // Et l'inverse : sur l'adresse de l'application, annoncer un domaine d'entreprise ne mène qu'à la page neutre.
      const inverse = await proxy(new NextRequest("https://yzox-command.netlify.app/login", { headers: { host: "yzox-command.netlify.app", "x-forwarded-host": "devis.b.ch" } }));
      assert.equal(new URL(inverse.headers.get("x-middleware-rewrite")!).pathname, LIEN_INTROUVABLE);
      // Derrière un serveur qui recopie le même hôte dans x-forwarded-host : l'hôte du client, en minuscules, sans port.
      const derriere = await proxy(new NextRequest(`https://devis.b.ch/devis/accepter/${JETON}`, { headers: { host: "DEVIS.B.CH", "x-forwarded-host": "devis.b.ch:443" } }));
      assert.equal(derriere.headers.get("x-middleware-rewrite"), null);
      assert.equal(derriere.headers.get("x-robots-tag"), "noindex, nofollow");
    }),
  );
});

test("hôtes de l'application (APP_URL, le site Netlify et ses aperçus, APP_HOSTS, localhost hors production) : tout comme avant", async () => {
  await avecVariables({ APP_URL: "https://app.exemple.ch/", APP_HOSTS: "erigo.exemple.ch, https://autre.exemple.ch", SITE_NAME: "yzox-command" }, async () => {
    for (const hote of ["app.exemple.ch", "APP.exemple.ch:443", "localhost:3001", "127.0.0.1:3101", "yzox-command.netlify.app", "deploy-preview-12--yzox-command.netlify.app", "erigo.exemple.ch", "autre.exemple.ch"]) {
      for (const xfh of [undefined, hote]) {
        const headers: Record<string, string> = { host: hote, ...(xfh ? { "x-forwarded-host": xfh } : {}) };
        const accueil = await proxy(new NextRequest("https://app.exemple.ch/", { headers }));
        assert.equal(new URL(accueil.headers.get("location")!).pathname, "/login", hote);
        assert.equal(accueil.headers.get("x-robots-tag"), null, hote);
        // Images de public/ : servies comme avant, sans session ni redirection.
        const image = await proxy(new NextRequest("https://app.exemple.ch/icon.png", { headers }));
        assert.equal(image.status, 200, hote);
        assert.equal(image.headers.get("x-middleware-rewrite"), null, hote);
        assert.equal(image.headers.get("location"), null, hote);
      }
    }
    // Une autre adresse Netlify n'est pas l'application.
    const autre = await proxy(new NextRequest("https://foo.netlify.app/login", { headers: { host: "foo.netlify.app" } }));
    assert.equal(new URL(autre.headers.get("x-middleware-rewrite")!).pathname, LIEN_INTROUVABLE);
  });
});

test("APP_URL absente : tout hôte se comporte comme avant (l'équipe ne peut pas être enfermée dehors)", async () => {
  await avecVariables({ APP_URL: undefined, APP_HOSTS: undefined }, async () => {
    const accueil = await proxy(new NextRequest("https://devis.exemple.ch/", { headers: { host: "devis.exemple.ch" } }));
    assert.equal(new URL(accueil.headers.get("location")!).pathname, "/login");
    assert.equal(accueil.headers.get("x-robots-tag"), null);
    const connexion = await proxy(new NextRequest("https://devis.exemple.ch/login", { headers: { host: "devis.exemple.ch" } }));
    assert.equal(connexion.headers.get("x-middleware-rewrite"), null);
    assert.equal(connexion.headers.get("location"), null);
  });
});

test("sans session sur l'outil : la connexion porte l'adresse demandée (chemin et requête) quand elle est sûre, sinon rien", async () => {
  const UUID = "3f1c2b8e-1111-4111-8111-111111111111";
  await avecVariables(APP, () =>
    sansReseau(async () => {
      const vers = async (chemin: string) => {
        const reponse = await proxy(new NextRequest(`https://app.exemple.ch${chemin}`, { headers: { host: "app.exemple.ch" } }));
        const location = new URL(reponse.headers.get("location")!);
        assert.equal(location.origin, "https://app.exemple.ch", chemin);
        assert.equal(location.pathname, "/login", chemin);
        return location.searchParams.get("vers");
      };
      assert.equal(await vers(`/chantiers/${UUID}?onglet=lettre`), `/chantiers/${UUID}?onglet=lettre`);
      assert.equal(await vers("/lettres-et-offres?famille=a_relancer&retour=%2Ftour"), "/lettres-et-offres?famille=a_relancer&retour=%2Ftour");
      assert.equal(await vers("/tour"), "/tour");
      // Les anciennes adresses : après la connexion, leur page renvoie au nouvel écran.
      assert.equal(await vers(`/projets/${UUID}`), `/projets/${UUID}`);
      assert.equal(await vers("/tri"), "/tri");
      assert.equal(await vers(`/suivi?devis=${UUID}`), `/suivi?devis=${UUID}`);
      // L'accueil, une route d'API, une adresse qui n'est pas une page de l'outil : la connexion seule.
      assert.equal(await vers("/"), null);
      assert.equal(await vers("/api/autre"), null);
      assert.equal(await vers("/%2F%2Fautre.ch"), null);
      // La connexion elle-même, sans session : elle s'affiche (pas de boucle), son paramètre n'est pas suivi ici.
      const connexion = await proxy(new NextRequest("https://app.exemple.ch/login?vers=%2F%2Fautre.ch", { headers: { host: "app.exemple.ch" } }));
      assert.equal(connexion.headers.get("location"), null);
    }),
  );
});

test("adresse des devis d'un client : la page neutre, jamais la connexion ni un paramètre de retour, même avec « vers »", async () => {
  await avecVariables(APP, () =>
    sansReseau(async () => {
      for (const chemin of ["/login?vers=%2Fchantiers", "/login?vers=%2F%2Fautre.ch", "/chantiers?onglet=lettre", "/tri", "/?vers=%2Ftour"]) {
        const reponse = await proxy(requeteClient(chemin));
        assert.equal(new URL(reponse.headers.get("x-middleware-rewrite")!).pathname, LIEN_INTROUVABLE, chemin);
        assert.equal(reponse.headers.get("location"), null, chemin);
      }
    }),
  );
});

test("connecté sur la connexion, et connexion réussie : la même fonction trie l'adresse (jamais la connexion elle-même)", () => {
  const source = (chemin: string) => readFileSync(join(process.cwd(), chemin), "utf8");
  assert.match(source("src/proxy.ts"), /if \(isLoggedIn && isLoginPage\) \{\n\s+return redirectKeepingCookies\(request, response, versSur\(request\.nextUrl\.searchParams\.get\(PARAM_VERS\)\)\);/);
  assert.match(source("src/app/login/actions.ts"), /redirect\(versSur\(formData\.get\(PARAM_VERS\)\)\);/);
  assert.doesNotMatch(source("src/app/login/actions.ts"), /redirect\("\/"\)/);
  assert.match(source("src/app/login/page.tsx"), /const vers = versSur\(versBrut\);/);
  assert.match(source("src/app/login/page.tsx"), /<LoginForm vers=\{vers\} \/>/);
  assert.match(source("src/app/login/login-form.tsx"), /<input type="hidden" name=\{PARAM_VERS\} value=\{vers\} \/>/);
});
