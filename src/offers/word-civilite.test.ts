import assert from "node:assert/strict";
import { test } from "node:test";
import { texteSelonLaRegle } from "@/contacts/mise-en-page";
import { lettreSelonLeDepart } from "./depart";

// Le Word d'une lettre (relecture finale du lot 4, point 8) : la même règle de civilité que le PDF. Noms d'essai, aucune base.

const LETTRE = [
  "Objet : (Essai) Transformation d'une villa à Cully",
  "",
  "Madame, Monsieur,",
  "",
  "Nous avons pris connaissance de votre projet. (Essai)",
  "",
  "Veuillez agréer, Madame, Monsieur, nos salutations distinguées.",
].join("\n");

test("point 8 : le Word suit la même règle que le PDF (avant : « Madame, Monsieur, » toujours)", async () => {
  // Une lettre écrite d'un seul tenant est découpée comme le PDF la découpe.
  const seul = LETTRE.replace(/\n+/g, " ");
  assert.ok(texteSelonLaRegle(seul, "Claire Dupont", "madame", [], {}).includes("\n\nMadame Dupont,\n\n"));
  const lettre = { status: "pret", sent_at: null, recipient_name: "Claire Dupont", recipient_civilite: "madame", projects: { commune: "Cully" } };
  const aucune = { from: () => ({ select: () => ({ in: async () => ({ data: [], error: null }) }) }) } as never;
  const word = await lettreSelonLeDepart(aucune, "d1", lettre, LETTRE);
  assert.match(word, /\n\nMadame Dupont,\n\n/);
  assert.match(word, /Veuillez agréer, Madame, nos salutations distinguées\.$/);
  // Partie, avec sa formule gardée : celle-là, même si la civilité a changé depuis.
  const gardee = { from: () => ({ select: () => ({ in: async () => ({ data: [{ id: "d1", depart_appel: "Madame Dupont,", depart_politesse: "x", depart_date_lettre: null, lettre_imprimee_le: null }], error: null }) }) }) } as never;
  const partie = await lettreSelonLeDepart(gardee, "d1", { ...lettre, status: "envoye", sent_at: "2026-11-05T09:00:00Z", recipient_civilite: "monsieur" }, LETTRE);
  assert.match(partie, /\n\nMadame Dupont,\n\n/);
  // Partie avant ce code (rien de gardé) : la règle d'avant.
  const avant = await lettreSelonLeDepart(aucune, "d1", { ...lettre, status: "envoye", sent_at: "2026-11-05T09:00:00Z" }, LETTRE);
  assert.match(avant, /\n\nMadame, Monsieur,\n\n/);
  // La route du Word passe par là.
  const { readFileSync } = await import("node:fs");
  assert.ok(readFileSync("src/app/api/offres/[draftId]/docx/route.ts", "utf8").includes("await lettreSelonLeDepart(supabase, draftId, draft, contenu.cover_letter)"));
});
