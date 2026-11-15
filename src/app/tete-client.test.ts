import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sansCommentaires } from "@/outils-de-test/sans-commentaires";
import { teteClient } from "./devis/tete-client";

// Décision du patron (15.11.2026) : « Erigo ne doit en rien apparaître chez eux. » L'outil (icône, manifeste, nom) ne se
// présente qu'aux pages de l'équipe ; les pages du client portent l'image de l'entreprise du devis.

const APP = fileURLToPath(new URL(".", import.meta.url));
const read = (p: string) => readFileSync(join(APP, p), "utf8");
const walk = (dir: string): string[] =>
  readdirSync(join(APP, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const CLIENT = [...walk("devis"), ...walk("apercu")].filter((p) => /\.tsx?$/.test(p) && !p.endsWith(".test.ts"));
const SRC = join(APP, "..");

/** Fichiers de src/ atteints, d'import en import (relatifs et « @/ »), depuis ces fichiers de src/app. Chemins depuis src/. */
function atteints(depart: string[]) {
  const vus = new Set<string>();
  const resoudre = (de: string, cible: string) => {
    const base = cible.startsWith("@/") ? join(SRC, cible.slice(2)) : join(SRC, de, "..", cible);
    for (const fin of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) {
      try {
        if (readdirSync(join(base + fin, "..")).includes((base + fin).split("/").pop()!) && /\.tsx?$/.test(base + fin)) return (base + fin).slice(SRC.length + 1);
      } catch {}
    }
    return null;
  };
  const pile = depart.map((p) => join("app", p));
  while (pile.length) {
    const f = pile.pop()!;
    if (vus.has(f)) continue;
    vus.add(f);
    const code = readFileSync(join(SRC, f), "utf8");
    for (const [, cible] of code.matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)) {
      if (!cible.startsWith(".") && !cible.startsWith("@/")) continue;
      const r = resoudre(f, cible);
      if (r) pile.push(r);
    }
  }
  return [...vus];
}

test("aucune icône, aucun manifeste posés sur toutes les pages par un fichier de src/app (Next les poserait chez le client)", () => {
  const racine = readdirSync(APP, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);
  assert.deepEqual(racine.filter((f) => /^(icon|apple-icon|favicon|manifest|opengraph-image|twitter-image)\.[a-z]+$/.test(f)), []);
  assert.doesNotMatch(read("layout.tsx"), /export const metadata|generateMetadata/);
});

test("les pages de l'équipe hors coque et la coque déclarent l'outil (icône, manifeste, nom d'écran d'accueil)", () => {
  for (const p of ["(app)/layout.tsx", "login/page.tsx", "mot-de-passe/page.tsx", "auth/accept/page.tsx", "not-found.tsx"]) {
    assert.match(read(p), /\.\.\.METADONNEES_OUTIL/, p);
  }
});

test("pages du client : rien de l'outil, leur propre en-tête et leurs couleurs", () => {
  assert.deepEqual(CLIENT.filter((p) => /@\/brand\/(marque|nom|metadonnees)|METADONNEES_OUTIL|NOM_APPLICATION|\bmanifest\b|icon\.png|apple-icon/.test(read(p))), []);
  for (const p of CLIENT.filter((f) => f.endsWith("page.tsx"))) {
    assert.match(read(p), /teteClient\(/, p);
    assert.match(read(p), /viewport(: Viewport)? = VIEWPORT_CLIENT/, p);
  }
});

test("aucun fichier ni dossier d'icône ou de manifeste sous les pages du client (Next les poserait sur ces pages)", () => {
  const morceaux = [...walk("devis"), ...walk("apercu")].flatMap((p) => p.split("/"));
  assert.deepEqual(morceaux.filter((m) => /^(icon|apple-icon|favicon|manifest|opengraph-image|twitter-image)\d*\.[a-z]+$/i.test(m)), []);
});

test("pages du client : ni « Erigo » ni « Yzox » écrit dans le code (commentaires exclus)", () => {
  assert.deepEqual(CLIENT.filter((p) => /erigo|yzox/i.test(sansCommentaires(p, read(p)))), []);
});

test("pages du client : aucun import, même indirect, de la marque, des pièces v4, de Figtree ou d'une police next/font", () => {
  const graphe = atteints(CLIENT);
  assert.ok(graphe.includes("quotes/accept.ts"), "le graphe des imports suit bien les fichiers");
  const interdits = graphe.filter((f) => /^brand\/(marque|metadonnees)\.tsx?$|^kit\/|^app\/(police-connexion|auth-card|not-found)\.tsx?$/.test(f));
  assert.deepEqual(interdits, []);
  assert.deepEqual(graphe.filter((f) => /from\s+"next\/font/.test(readFileSync(join(SRC, f), "utf8"))), []);
});

test("en-tête du client : l'icône au logo seulement si l'entreprise en a un, le nom de l'entreprise sous l'icône", () => {
  const avec = teteClient({ titre: "Devis n° 1 de MS Charpente et Couverture SA", entreprise: "MS Charpente et Couverture SA", icone: "/devis/accepter/x/icone" });
  assert.deepEqual(avec.icons, { icon: [{ url: "/devis/accepter/x/icone", sizes: "180x180", type: "image/png" }], apple: [{ url: "/devis/accepter/x/icone", sizes: "180x180", type: "image/png" }] });
  // Seul le titre est donné, comme avant le lot 9. Next ajoute de lui-même « mobile-web-app-capable » et la barre d'état
  // « default » (valeurs par défaut de appleWebApp) : le client reçoit les mêmes trois balises qu'avant le lot.
  assert.deepEqual(avec.appleWebApp, { title: "MS Charpente" });
  assert.equal(avec.manifest, undefined);
  assert.equal(avec.applicationName, undefined);
  const sans = teteClient({ titre: "Votre devis", entreprise: null, icone: null });
  assert.equal(sans.icons, undefined);
  assert.deepEqual(sans.appleWebApp, { title: "Votre devis" });
});

test("la page introuvable générale, glissée par Next dans toutes les pages, ne charge pas Figtree et rend la page neutre sous /devis", () => {
  // Une police next/font importée par not-found.tsx (ou par ce qu'il importe) serait préchargée sur les pages du client.
  for (const p of ["not-found.tsx", "auth-card.tsx", "devis/lien-invalide.tsx", "carte-romande.tsx"]) {
    assert.doesNotMatch(read(p), /@\/kit\/police|next\/font|police-connexion/, p);
  }
  assert.match(read("not-found.tsx"), /get\(ENTETE_ESPACE_CLIENT\)/);
  assert.match(read("not-found.tsx"), /if \(await chezLeClient\(\)\) return <LienInvalide \/>/);
  assert.match(read("not-found.tsx"), /if \(await chezLeClient\(\)\) return teteClient\(/);
  for (const p of ["login/page.tsx", "mot-de-passe/page.tsx", "auth/accept/page.tsx"]) assert.match(read(p), /police=\{POLICE_CONNEXION\}/, p);
});
