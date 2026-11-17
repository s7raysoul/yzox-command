import assert from "node:assert/strict";
import { test } from "node:test";
import { avecLaCivilite, formulesAuDepart } from "@/contacts/mise-en-page";
import { apercuAvecCivilite } from "./apercu-civilite";

// L'aperçu « telle qu'elle partira » de l'écran de la lettre (lettre/[companyId]/page.tsx), par e-mail comme par la poste.
const TEXTE = "Madame, Monsieur,\n\nNous serions heureux de vous proposer nos services.\n\nVeuillez agréer, Madame, Monsieur, nos salutations distinguées.";
const CLAIRE = { recipient_name: "Claire Dupont", recipient_civilite: "madame" };

test("étape 14 : pas encore partie, l'aperçu montre « Madame Dupont, » quand « Madame » est choisie", () => {
  assert.match(apercuAvecCivilite(TEXTE, { ...CLAIRE, sent_at: null }, []), /^Madame Dupont,/);
  assert.equal(avecLaCivilite(TEXTE, "Claire Dupont", null, []).startsWith("Madame, Monsieur,"), true);
});

// Relecture finale, point 1 : une lettre partie se montre comme elle est partie — la formule gardée à son départ, jamais
// « Madame, Monsieur, » quand elle est partie en « Madame Dupont, » (ce que l'ancien test garantissait à tort).
test("relecture finale, point 1 : une lettre partie se montre comme elle est partie (la formule gardée au départ)", () => {
  const aPartir = apercuAvecCivilite(TEXTE, { ...CLAIRE, sent_at: null }, []);
  const garde = formulesAuDepart(TEXTE, "Claire Dupont", "madame", []);
  const partie = apercuAvecCivilite(TEXTE, { ...CLAIRE, sent_at: "2026-11-05T09:00:00Z", status: "envoye", depart_appel: garde.appel } as never, []);
  assert.equal(partie, aPartir);
  assert.match(partie, /^Madame Dupont,[^]*Veuillez agréer, Madame, nos salutations distinguées\.$/);
  // La civilité changée après le départ : l'aperçu de la lettre partie ne change pas.
  const changee = apercuAvecCivilite(TEXTE, { recipient_name: "Claire Dupont", recipient_civilite: "monsieur", sent_at: "2026-11-05T09:00:00Z", depart_appel: garde.appel } as never, []);
  assert.equal(changee, aPartir);
  // Partie avant ce code (rien de gardé) : la règle d'avant, seulement pour elle.
  const ancienne = apercuAvecCivilite(TEXTE, { ...CLAIRE, sent_at: "2026-11-05T09:00:00Z" }, []);
  assert.equal(ancienne, avecLaCivilite(TEXTE, "Claire Dupont", "madame", [], { choixDuPatron: false }));
});
