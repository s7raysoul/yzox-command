import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { teteClient } from "./devis/tete-client";

// Décision du patron (15.11.2026) : « Erigo ne doit en rien apparaître chez eux. » L'outil (icône, manifeste, nom) ne se
// présente qu'aux pages de l'équipe ; les pages du client portent l'image de l'entreprise du devis.

const APP = fileURLToPath(new URL(".", import.meta.url));
const read = (p: string) => readFileSync(join(APP, p), "utf8");
const walk = (dir: string): string[] =>
  readdirSync(join(APP, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const CLIENT = [...walk("devis"), ...walk("apercu")].filter((p) => /\.tsx?$/.test(p) && !p.endsWith(".test.ts"));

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

test("en-tête du client : l'icône au logo seulement si l'entreprise en a un, le nom de l'entreprise sous l'icône", () => {
  const avec = teteClient({ titre: "Devis n° 1 de MS Charpente et Couverture SA", entreprise: "MS Charpente et Couverture SA", icone: "/devis/accepter/x/icone" });
  assert.deepEqual(avec.icons, { icon: [{ url: "/devis/accepter/x/icone", sizes: "180x180", type: "image/png" }], apple: [{ url: "/devis/accepter/x/icone", sizes: "180x180", type: "image/png" }] });
  assert.equal((avec.appleWebApp as { title: string }).title, "MS Charpente");
  assert.equal(avec.manifest, undefined);
  assert.equal(avec.applicationName, undefined);
  const sans = teteClient({ titre: "Votre devis", entreprise: null, icone: null });
  assert.equal(sans.icons, undefined);
  assert.equal((sans.appleWebApp as { title: string }).title, "Votre devis");
});

test("la page introuvable générale, glissée par Next dans toutes les pages, ne charge pas Figtree et rend la page neutre sous /devis", () => {
  // Une police next/font importée par not-found.tsx (ou par ce qu'il importe) serait préchargée sur les pages du client.
  for (const p of ["not-found.tsx", "auth-card.tsx", "devis/lien-invalide.tsx", "carte-romande.tsx"]) {
    assert.doesNotMatch(read(p), /@\/kit\/police|next\/font|police-connexion/, p);
  }
  assert.match(read("not-found.tsx"), /get\(ENTETE_ESPACE_CLIENT\)\) return <LienInvalide \/>/);
  for (const p of ["login/page.tsx", "mot-de-passe/page.tsx", "auth/accept/page.tsx"]) assert.match(read(p), /police=\{POLICE_CONNEXION\}/, p);
});

test("/favicon.ico : réponse vide du proxy, jamais la page introuvable de l'outil", () => {
  const proxy = readFileSync(join(APP, "../proxy.ts"), "utf8");
  assert.match(proxy, /pathname === "\/favicon\.ico"\) \{\n\s+return new NextResponse\(null, \{ status: 404/);
  assert.doesNotMatch(proxy.slice(proxy.indexOf("export const config")), /favicon/);
});
