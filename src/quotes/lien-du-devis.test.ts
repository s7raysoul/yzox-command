import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { lienDuDevis } from "./lien-du-devis";

test("lien du devis pour l'équipe : /chantiers/devis/<id>, avec l'origine s'il y en a une ; jamais sous /devis", () => {
  assert.equal(lienDuDevis("q1"), "/chantiers/devis/q1");
  assert.equal(lienDuDevis("q1", "suivi"), "/chantiers/devis/q1?depuis=suivi");
  assert.equal(lienDuDevis("q1").startsWith("/devis"), false);
});

test("alertes, récapitulatif, agenda, recherche rapide, Suivi, À valider, page « gagné » : le lien vient de lienDuDevis", () => {
  const fichiers = [
    "src/quotes/signals.ts",
    "src/quotes/client-messages.ts",
    "src/digest/build.ts",
    "src/agenda/events.ts",
    "src/app/(app)/shell/command-palette.tsx",
    // Les anciennes adresses (Suivi, À valider, « gagné »…) : leurs renvois.
    "src/lib/renvois.ts",
    "src/app/(app)/(coque)/a-valider/page.tsx",
    "src/app/(app)/(coque)/gagne/[kind]/[id]/page.tsx",
  ];
  for (const f of fichiers) {
    const texte = readFileSync(join(process.cwd(), f), "utf8");
    assert.equal(/href: `\/entreprises\/\$\{[^}]+\}\/devis\/|url: `\/entreprises\/\$\{[^}]+\}\/devis\/|= `\/entreprises\/\$\{[^}]+\}\/devis\/\$\{/.test(texte), false, f);
    assert.match(texte, /lienDuDevis\(/, f);
  }
  // Les liens pour l'équipe dans ses e-mails : l'adresse de l'application, jamais celle d'une entreprise.
  for (const f of ["src/quotes/client-messages.ts", "src/quotes/accept.ts"]) {
    assert.match(readFileSync(join(process.cwd(), f), "utf8"), /\$\{await adresseDeLApplication\(\)\}\$\{lienDuDevis\(quote\.id\)\}/, f);
  }
});

test("accueil, chantiers, plan du jour : plus aucune adresse de devis fabriquée à la main, plus de repli vers l'ancien suivi", () => {
  const fichiers = [
    "src/today/rules.ts",
    "src/chantiers/chantiers.ts",
    "src/app/(app)/(coque)/_aujourdhui/cartes.tsx",
    "src/app/(app)/(coque)/page.tsx",
    "src/app/(app)/(plein-ecran)/chantiers/[id]/page.tsx",
  ];
  for (const f of fichiers) {
    const texte = readFileSync(join(process.cwd(), f), "utf8");
    assert.equal(/`\/entreprises\/\$\{[^}]+\}\/devis\/\$\{/.test(texte), false, f);
    assert.match(texte, /lienDuDevis\(/, f);
  }
  const cartes = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/_aujourdhui/cartes.tsx"), "utf8");
  assert.equal(cartes.includes('"/suivi"'), false);
});
