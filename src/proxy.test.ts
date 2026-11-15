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
  // Et toujours rien de plus pour les images de l'équipe et les fichiers de Next.
  for (const chemin of ["/icon.png", "/apple-icon.png", "/ambiance/x.jpg", "/_next/static/x.js"]) assert.equal(filtre.test(chemin), false, chemin);
  assert.ok(filtre.test("/apple-touch-icon.png"));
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
