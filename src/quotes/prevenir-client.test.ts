import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { emailDebutDesTravaux, lienPrevenirLeClient } from "./prevenir-client";

// « Prévenir le client » du début des travaux : le texte de l'ancienne page « Chantier signé », mot pour mot.

const d = { titre: "Balcons (Essai)", debut: "2026-12-07", aujourdhui: "2026-11-17", entreprise: { name: "(Essai) SA", signatory_name: "Jean Essai" } };

test("le texte que lit le client ne change pas d'un mot (celui de l'ancienne page)", () => {
  assert.deepEqual(emailDebutDesTravaux(d), {
    objet: "Début des travaux : Balcons (Essai)",
    message:
      "Bonjour,\n\nNous prévoyons de commencer les travaux (Balcons (Essai)) le lundi 7 décembre. Nous vous recontactons quelques jours avant pour l'organisation.\n\nMeilleures salutations\nJean Essai",
  });
  // L'année n'est écrite que si elle change ; sans signataire, le nom de l'entreprise signe ; jamais le nom de l'application.
  const loin = emailDebutDesTravaux({ ...d, debut: "2027-03-01", entreprise: { name: "(Essai) SA", signatory_name: " " } });
  assert.match(loin.message, /le lundi 1er mars 2027\. /);
  assert.match(loin.message, /\n\(Essai\) SA$/);
  assert.doesNotMatch(`${loin.objet} ${loin.message}`, /Erigo|Yzox/i);
});

test("le lien ouvre la messagerie du patron, l'e-mail prêt ; rien ne part de l'application", () => {
  const lien = lienPrevenirLeClient("client@example.invalid", d);
  assert.ok(lien.startsWith("mailto:client@example.invalid?subject="));
  const u = new URL(lien);
  assert.equal(u.searchParams.get("subject"), emailDebutDesTravaux(d).objet);
  assert.equal(u.searchParams.get("body"), emailDebutDesTravaux(d).message);
  assert.ok(lienPrevenirLeClient(null, d).startsWith("mailto:?subject="));
  const source = readFileSync(join(process.cwd(), "src/quotes/prevenir-client.ts"), "utf8");
  assert.doesNotMatch(source, /sendCompanyEmail|from\(/);
});

test("l'ancienne page et la page du devis prennent le même e-mail", () => {
  const lire = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
  assert.match(lire("src/app/(app)/(coque)/gagne/[kind]/[id]/page.tsx"), /lienPrevenirLeClient\(win\.email, \{ titre: win\.title, debut: win\.startOn, aujourdhui: today, entreprise: win\.company \}\)/);
  const page = lire("src/app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/page.tsx");
  assert.match(page, /debutTravaux: q\.works_start_on,/);
  assert.match(page, /titre: q\.accepted_title \?\? q\.title \?\? projectHeading\(projet, "Chantier"\)/);
});

test("l'adresse du lien : encodée, et une seule adresse simple ; « a@b.ch&cc=x » ou deux adresses ne passent pas", async () => {
  const { adresseDuLien } = await import("./prevenir-client");
  assert.equal(adresseDuLien(" client@example.invalid "), "client@example.invalid");
  assert.equal(adresseDuLien("prenom.nom+devis@exemple-sa.ch"), "prenom.nom+devis@exemple-sa.ch");
  for (const mauvaise of ["a@b.ch&cc=x@y.ch", "a@b.ch?bcc=x@y.ch", "a@b.ch,c@d.ch", "a b@c.ch", "a@b", "<a@b.ch>", "a@b.ch%0Abcc:x@y.ch"]) {
    assert.equal(adresseDuLien(mauvaise), "", mauvaise);
  }
  const lien = lienPrevenirLeClient("a@b.ch&cc=x@y.ch", d);
  assert.ok(lien.startsWith("mailto:?subject="));
  assert.equal(new URL(lien).searchParams.get("cc"), null);
  // Le « + » est permis tel quel dans un lien mailto: ; « % » est encodé.
  assert.ok(lienPrevenirLeClient("nom+devis@exemple.ch", d).startsWith("mailto:nom+devis@exemple.ch?subject="));
  assert.ok(lienPrevenirLeClient("nom%devis@exemple.ch", d).startsWith("mailto:nom%25devis@exemple.ch?subject="));
});
