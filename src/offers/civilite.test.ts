import assert from "node:assert/strict";
import { test } from "node:test";
import { emailSelonLaCivilite } from "./civilite";

// Tour 13, 3 : l'e-mail d'une lettre suit la civilité choisie du destinataire, à la mise en page (le texte gardé ne change pas).

const texte = "Madame, Monsieur,\n\nNous avons pris connaissance de votre projet de villa à Bulle.\n\nVeuillez agréer, Madame, Monsieur, nos salutations distinguées.";

test("l'e-mail suit la civilité choisie : « Madame Dupont, » et la politesse ; le texte gardé ne change pas ; une offre, inchangée", () => {
  const content = { email_subject: "[Essai] Objet", email_body: texte, questions: [] };
  const d = { kind: "prise_de_contact", content, recipient_name: "Claire Dupont", recipient_civilite: "madame", projects: { commune: "Bulle" } };
  assert.equal(
    emailSelonLaCivilite(d).email_body,
    "Madame Dupont,\n\nNous avons pris connaissance de votre projet de villa à Bulle.\n\nVeuillez agréer, Madame, nos salutations distinguées.",
  );
  assert.equal(content.email_body, texte, "le texte gardé ne change pas");
  assert.equal(emailSelonLaCivilite({ ...d, recipient_civilite: null }).email_body, texte, "sans civilité choisie : comme avant");
  assert.equal(emailSelonLaCivilite({ ...d, kind: "offre" }).email_body, texte);
  // La première ligne retouchée par le patron : rien n'est remplacé.
  const retouche = { ...d, content: { ...content, email_body: texte.replace("Madame, Monsieur,\n", "Chère Madame,\n") } };
  assert.equal(emailSelonLaCivilite(retouche).email_body, retouche.content.email_body);
});
