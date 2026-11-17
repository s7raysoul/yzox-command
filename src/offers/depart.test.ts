import assert from "node:assert/strict";
import { test } from "node:test";
import { appliquerFormule, decouperLettre, formulesAuDepart, regleDeLaLettre } from "@/contacts/mise-en-page";
import { departAEcrire } from "./depart";

// Ce qui part reste comme il est parti (relecture finale du lot 4, point 1). Noms d'essai, aucune base.

const LETTRE = [
  "Objet : (Essai) Transformation d'une villa à Cully",
  "",
  "Madame, Monsieur,",
  "",
  "Nous avons pris connaissance de votre projet. (Essai)",
  "",
  "Veuillez agréer, Madame, Monsieur, nos salutations distinguées.",
].join("\n");

/** Les paragraphes que le PDF imprime (letterDocument : decouperLettre puis appliquerFormule avec la règle de la lettre). */
const imprime = (nom: string, civ: string | null, regle: Parameters<typeof appliquerFormule>[4]) => appliquerFormule(decouperLettre(LETTRE).paragraphs, nom, civ, [], regle);

test("point 1 : imprimée, puis postée, puis réimprimée — la même formule et la même politesse (avant : « Madame, Monsieur, » à la réimpression)", () => {
  for (const [nom, civ, appel, politesse] of [
    ["Claire Dupont", "madame", "Madame Dupont,", "Veuillez agréer, Madame, nos salutations distinguées."],
    ["Dupont SA", "monsieur", "Monsieur,", "Veuillez agréer, Monsieur, nos salutations distinguées."],
    ["Hoirie Rochat", "madame", "Madame,", "Veuillez agréer, Madame, nos salutations distinguées."],
    ["Mme Claire Dupont", "madame", "Madame Dupont,", "Veuillez agréer, Madame, nos salutations distinguées."],
  ] as const) {
    // Avant le départ : la civilité choisie.
    const avant = imprime(nom, civ, regleDeLaLettre({ partie: false }));
    assert.deepEqual([avant[0], avant[2]], [appel, politesse], nom);
    // Au départ : ce qui est imprimé est gardé.
    const garde = formulesAuDepart(LETTRE, nom, civ, []);
    assert.deepEqual(garde, { appel, politesse }, nom);
    // Réimprimée après « Oui, postée » : la formule gardée vaut telle quelle.
    const apres = imprime(nom, civ, regleDeLaLettre({ partie: true, departAppel: garde.appel }));
    assert.deepEqual(apres, avant, nom);
    // L'ancien code (partie, sans rien de gardé) : « Madame, Monsieur, » pour Claire Dupont — le défaut relevé.
    if (nom === "Claire Dupont") assert.equal(imprime(nom, civ, { choixDuPatron: false })[0], "Madame, Monsieur,");
  }
  // Partie avant ce code (rien de gardé) : la règle d'avant, seulement pour elle.
  assert.deepEqual(regleDeLaLettre({ partie: true, departAppel: null }), { choixDuPatron: false });
  // La civilité changée après le départ ne change pas la lettre partie.
  const garde = formulesAuDepart(LETTRE, "Claire Dupont", "madame", []);
  assert.equal(imprime("Claire Dupont", "monsieur", regleDeLaLettre({ partie: true, departAppel: garde.appel }))[0], "Madame Dupont,");
});

test("point 1 : ce qui est gardé au départ — l'e-mail ou la lettre qui part, une prise de contact seulement", () => {
  const d = { kind: "prise_de_contact", content: { cover_letter: LETTRE, email_body: "Madame, Monsieur,\n\n(Essai) Texte.\n\nMeilleures salutations, Madame, Monsieur." }, recipient_name: "Claire Dupont", recipient_civilite: "madame", projects: { commune: "Cully" } };
  assert.deepEqual(departAEcrire(d, "lettre"), { depart_appel: "Madame Dupont,", depart_politesse: "Veuillez agréer, Madame, nos salutations distinguées." });
  assert.deepEqual(departAEcrire(d, "email"), { depart_appel: "Madame Dupont,", depart_politesse: "Meilleures salutations, Madame." });
  assert.deepEqual(departAEcrire({ ...d, kind: "offre" }, "lettre"), {});
  // Sans civilité sûre : « Madame, Monsieur, » est gardé (jamais vide : la lettre est partie depuis ce code).
  assert.equal(departAEcrire({ ...d, recipient_civilite: null, recipient_name: "(Essai) Bureau" }, "lettre").depart_appel, "Madame, Monsieur,");
});
