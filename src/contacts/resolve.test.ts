import assert from "node:assert/strict";
import { test } from "node:test";
import { postalLines, resolveRecipient, type RecipientInput } from "@/contacts/resolve";

function input(overrides: Partial<RecipientInput> = {}): RecipientInput {
  return {
    source: "fr_fo",
    architect: "Peter Blatter Architektur AG",
    architectContact: "Freiburgstrasse 112, 3280 Murten",
    applicant: "Bistrottino Murten GmbH, Hauptgasse 49, 51, 3280 Murten",
    owner: null,
    architectRecord: null,
    ...overrides,
  };
}

test("postalLines : découpe sur les virgules et les retours à la ligne, NPA exigé sur la dernière ligne", () => {
  assert.deepEqual(postalLines("Route du Lac 19 ,\n 1787 Môtier"), ["Route du Lac 19", "1787 Môtier"]);
  assert.deepEqual(postalLines("Case postale 12, CH-1700 Fribourg"), ["Case postale 12", "CH-1700 Fribourg"]);
  assert.deepEqual(postalLines("Hauptgasse 49, 51, 3280 Murten"), ["Hauptgasse 49, 51", "3280 Murten"]);
  assert.equal(postalLines("Route du Lac 19, Môtier"), null);
  assert.equal(postalLines("Route du Lac 19, 0787 Môtier"), null);
  assert.equal(postalLines(null), null);
});

test("1. e-mail de l'architecte", () => {
  const r = resolveRecipient(input({ architectRecord: { email: "info@bureau.ch", phone: "026 123 45 67", address: null } }));
  assert.equal(r.channel, "email");
  assert.equal(r.kind, "architecte");
  assert.equal(r.name, "Peter Blatter Architektur AG");
  assert.equal(r.email, "info@bureau.ch");
  assert.equal(r.source, "Fiche de l'architecte");
  assert.equal(r.missing, null);
});

test("2. téléphone de l'architecte", () => {
  const r = resolveRecipient(input({ architectRecord: { email: null, phone: "026 123 45 67", address: null } }));
  assert.equal(r.channel, "telephone");
  assert.equal(r.phone, "026 123 45 67");
  assert.equal(r.email, null);
  assert.equal(r.source, "Fiche de l'architecte");
});

test("3. courrier à l'architecte, adresse de l'avis", () => {
  const r = resolveRecipient(input({ architectRecord: { email: null, phone: null, address: "Autre rue 1, 1700 Fribourg" } }));
  assert.equal(r.channel, "courrier");
  assert.equal(r.kind, "architecte");
  assert.equal(r.name, "Peter Blatter Architektur AG");
  assert.deepEqual(r.addressLines, ["Freiburgstrasse 112", "3280 Murten"]);
  assert.equal(r.source, "Avis de la Feuille officielle (FR)");
});

test("3. courrier à l'architecte neuchâtelois : adresse de la fiche, nom sans l'adresse", () => {
  const r = resolveRecipient(
    input({
      source: "ne_sitn",
      architect: "Winkenbach SA, Allée du Laser 9, 2300 La Chaux-de-Fonds",
      architectContact: null,
      applicant: null,
      architectRecord: { email: null, phone: null, address: "Allée du Laser 9, 2300 La Chaux-de-Fonds" },
    }),
  );
  assert.equal(r.channel, "courrier");
  assert.equal(r.name, "Winkenbach SA");
  assert.deepEqual(r.addressLines, ["Allée du Laser 9", "2300 La Chaux-de-Fonds"]);
  assert.equal(r.source, "Fiche de l'architecte");
});

test("4. courrier au requérant, puis au propriétaire s'il manque", () => {
  const applicant = resolveRecipient(input({ architectContact: null }));
  assert.equal(applicant.channel, "courrier");
  assert.equal(applicant.kind, "requerant");
  assert.equal(applicant.name, "Bistrottino Murten GmbH");
  assert.deepEqual(applicant.addressLines, ["Hauptgasse 49, 51", "3280 Murten"]);
  assert.equal(applicant.source, "Avis de la Feuille officielle (FR)");

  const owner = resolveRecipient(
    input({ source: "ne_sitn", architect: "", architectContact: null, applicant: null, owner: "Jean Dupont, 2525 Le Landeron" }),
  );
  assert.equal(owner.kind, "proprietaire");
  assert.equal(owner.name, "Jean Dupont");
  assert.deepEqual(owner.addressLines, ["2525 Le Landeron"]);
  assert.equal(owner.source, "Avis de la Feuille officielle (NE)");
});

test("5. sans moyen de joindre : la raison dépend du canton", () => {
  const vd = resolveRecipient(input({ source: "vd_camac", architect: null, architectContact: null, applicant: null }));
  assert.equal(vd.channel, null);
  assert.equal(vd.kind, null);
  assert.equal(vd.missing, "L'avis vaudois ne nomme pas l'architecte.");
  assert.equal(vd.source, "");

  const ge = resolveRecipient(input({ source: "ge_sitg", architect: null, architectContact: null, applicant: null }));
  assert.equal(ge.missing, "Le registre genevois ne publie pas l'architecte.");

  const fr = resolveRecipient(input({ architectContact: null, applicant: "Pascal Umiker" }));
  assert.equal(fr.channel, null);
  assert.equal(fr.name, "Peter Blatter Architektur AG");
  assert.equal(fr.missing, "L'avis ne donne pas d'adresse complète.");
});

test("adresse sans NPA : pas de courrier", () => {
  const r = resolveRecipient(input({ architectContact: "Freiburgstrasse 112, Murten", applicant: "Bistrottino Murten GmbH, Hauptgasse 49, Murten" }));
  assert.equal(r.channel, null);
  assert.deepEqual(r.addressLines, []);
  assert.equal(r.missing, "L'avis ne donne pas d'adresse complète.");
});
