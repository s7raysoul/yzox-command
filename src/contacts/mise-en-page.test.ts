import assert from "node:assert/strict";
import { test } from "node:test";
import { appliquerFormule, decouperLettre, formuleDAppel } from "./mise-en-page";

// Mise en page des lettres imprimées (lot 4) : des paragraphes propres et la formule d'appel, sans jamais changer les mots.

// La lettre d'essai de l'ergonome, écrite d'un seul tenant (aucun retour à la ligne) : le PDF la sortait en un bloc gras.
export const LETTRE_SEUL_TENANT =
  "Objet : Mise à l'enquête N° FRIAC essai-e14a7000-2, transformation d'une maison, Route de l'Essai 2, Bourg. Madame, Monsieur, Nous avons pris connaissance de la mise à l'enquête du projet de transformation et d'agrandissement d'une maison familiale, Route de l'Essai 2 à Bourg, référencée N° FRIAC essai-e14a7000-2, dont l'enquête publique se termine le 03.12.2026. Lettres 1 Sàrl, dont le siège se trouve à Lausanne, exerce des travaux d'essai, en neuf comme en rénovation, et ces travaux entrent dans le champ de nos activités. Nous souhaitons prendre contact avec vous afin de vous proposer nos services pour la suite du projet, qu'il s'agisse d'une visite du site, de l'établissement d'une offre ou de conseils techniques sur la mise en œuvre. Nous serions reconnaissants de nous indiquer si les travaux sont déjà attribués et, si ce n'est pas le cas, à quelle personne nous devrions nous adresser. Nous vous remercions de l'attention portée à notre message et restons volontiers à votre disposition au téléphone au +41 21 000 00 00 ou par e-mail à contact@example.invalid. Nous vous prions d'agréer, Madame, Monsieur, l'expression de nos salutations distinguées.";

/** L'ancien découpage de letters.tsx, tel qu'il était (pour vérifier qu'une lettre bien écrite ne change pas). */
function ancien(texte: string) {
  const lines = texte.replace(/\r\n?/g, "\n").split("\n");
  const i = lines.findIndex((l) => /^objet\s*:/i.test(l.trim()));
  return {
    subject: i >= 0 ? lines[i].trim() : null,
    paragraphs: lines
      .filter((_, j) => j !== i)
      .join("\n")
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter(Boolean),
  };
}

test("lettre d'un seul tenant : l'objet s'arrête à la formule d'appel, des paragraphes propres, aucun mot changé", () => {
  const { subject, paragraphs } = decouperLettre(LETTRE_SEUL_TENANT);
  assert.equal(subject, "Objet : Mise à l'enquête N° FRIAC essai-e14a7000-2, transformation d'une maison, Route de l'Essai 2, Bourg.");
  assert.equal(paragraphs[0], "Madame, Monsieur,");
  assert.ok(paragraphs.length >= 4, `${paragraphs.length} paragraphes`);
  assert.ok(paragraphs.every((p) => p.length <= 500));
  assert.match(paragraphs.at(-1)!, /^Nous vous prions d'agréer, Madame, Monsieur, l'expression de nos salutations distinguées\.$/);
  // Les mots, dans l'ordre : rien d'ajouté, rien de retiré.
  const mots = (t: string) => t.split(/\s+/).filter(Boolean);
  assert.deepEqual(mots([subject, ...paragraphs].join(" ")), mots(LETTRE_SEUL_TENANT));
});

test("une lettre écrite avec des retours garde exactement le découpage d'avant", () => {
  for (const texte of [
    "Objet : Projet de villa\n\nMadame, Monsieur,\n\nNous avons pris connaissance du projet.\nNous restons à disposition.\n\nVeuillez agréer nos salutations.",
    "Madame, Monsieur,\nNous avons pris connaissance du projet. Dans l'attente de votre réponse.",
    "Objet : Offre\n\nTexte.",
  ]) {
    assert.deepEqual(decouperLettre(texte), ancien(texte), texte.slice(0, 30));
  }
});

test("objet : « Objet : Monsieur Dupont, villa… » d'une lettre bien écrite reste entier ; seul tenant sans point, coupé à « Madame, Monsieur, »", () => {
  // Lettre bien écrite : exactement comme avant, l'objet n'est jamais coupé, même s'il commence par une civilité.
  for (const texte of [
    "Objet : Monsieur Dupont, villa à Bulle\n\nMadame, Monsieur,\n\nNous avons pris connaissance du projet.",
    "Objet : Madame Dupont, transformation. Madame, Monsieur, texte sur la même ligne\n\nSuite.",
  ]) {
    assert.deepEqual(decouperLettre(texte), ancien(texte), texte.slice(0, 30));
  }
  assert.equal(decouperLettre("Objet : Monsieur Dupont, villa à Bulle\n\nMadame, Monsieur,\n\nTexte.").subject, "Objet : Monsieur Dupont, villa à Bulle");
  // Seul tenant, l'objet sans point final : il s'arrête quand même à la formule générique.
  const sansPoint = decouperLettre("Objet : Construction d'une villa à Bulle Madame, Monsieur, Nous avons pris connaissance du projet. Meilleures salutations");
  assert.equal(sansPoint.subject, "Objet : Construction d'une villa à Bulle");
  assert.deepEqual(sansPoint.paragraphs, ["Madame, Monsieur,", "Nous avons pris connaissance du projet.", "Meilleures salutations"]);
  // Seul tenant, l'objet commence par « Monsieur Dupont, » : la coupure se fait à la formule d'après, jamais juste après « Objet : ».
  const civilite = decouperLettre("Objet : Monsieur Dupont, villa à Bulle. Madame, Monsieur, Nous avons pris connaissance du projet.");
  assert.equal(civilite.subject, "Objet : Monsieur Dupont, villa à Bulle.");
  assert.deepEqual(civilite.paragraphs, ["Madame, Monsieur,", "Nous avons pris connaissance du projet."]);
  // Seul tenant sans aucune formule : l'objet reste la ligne (rien n'est inventé).
  assert.equal(decouperLettre("Objet : Offre pour Monsieur Dupont, architecte").subject, "Objet : Offre pour Monsieur Dupont, architecte");
});

test("formule d'appel : la civilité du nom, sinon « Madame, Monsieur, » reste", () => {
  // Un prénom et le nom tout en majuscules ; un seul mot après la civilité ne suffit pas (« M. Kevin », « M. Dupont » : on ne
  // sait pas lequel est le nom de famille), sauf civilité saisie.
  for (const nom of ["M. Dupont", "Madame Dupont", "Mme Dupont-Rossier", "M. Kevin", "M. Luca", "M. de Montmollin"]) assert.equal(formuleDAppel(nom), null, nom);
  assert.equal(formuleDAppel("Dupont", "monsieur"), "Monsieur Dupont,");
  assert.equal(formuleDAppel("Dupont-Rossier", "madame"), "Madame Dupont-Rossier,");
  assert.equal(formuleDAppel("M. Jean-Marc DUPONT"), "Monsieur DUPONT,");
  assert.equal(formuleDAppel("M. J.-M. DUPONT"), "Monsieur DUPONT,");
  assert.equal(formuleDAppel("M. Jean DUPONT"), "Monsieur DUPONT,");
  assert.equal(formuleDAppel("M. J. DUPONT"), "Monsieur DUPONT,");
  assert.equal(formuleDAppel("Madame Anne GÉRARD"), "Madame GÉRARD,");
  // Dans le doute : « Madame, Monsieur, » reste.
  for (const nom of [
    "M. Jean Dupont",
    "Monsieur Jean de Montmollin",
    "[Essai] Jean Exemple",
    "Bureau d'architectes SA",
    "M. Dupont SA",
    "Monsieur Dupont Sàrl",
    "M. et Mme Dupont",
    "Monsieur & Madame Dupont",
    "Monsieur Madame Dupont",
    "M. Mme Dupont",
    "Monsieur",
    "M. J.",
    "",
    null,
  ]) {
    assert.equal(formuleDAppel(nom), null, String(nom));
  }
  assert.equal(formuleDAppel("M. Jean DE MONTMOLLIN"), "Monsieur DE MONTMOLLIN,", "la particule suit le nom");
  assert.equal(formuleDAppel("de Montmollin", "monsieur"), "Monsieur de Montmollin,");
  // Relecture du 16.11.2026 : état civil, tiers, un seul mot en majuscules, un prénom seul, une société ou un titre.
  for (const nom of [
    "Mme Dupont née Martin",
    "Mme Dupont née MARTIN",
    "Mme veuve Dupont",
    "Mme Vve DUPONT",
    "Mme Dupont c/o Martin",
    "Mme Dupont p.a. Gérance",
    "M. BRICOLAGE",
    "M. CFF",
    "Mme MARIE",
    "M. Pierre",
    "M. Jean-Pierre",
    "Mme Marie-Claire",
    "M. Dupont-Immobilier",
    "M. Dupont-SA",
    "M. Dupont Immobilier",
    "M. DUPONT FILS",
    "M. Dr DUPONT",
    "M. Prof. DUPONT",
    "M. le Syndic",
    "M. Dupont, architecte",
    "M. Dupont (architecte)",
    "M. ou Mme Dupont",
    "MM. Dupont",
    "Messieurs Dupont",
    "M. GÉRANCE",
    "Hoirie Dupont",
  ]) {
    assert.equal(formuleDAppel(nom), null, nom);
  }
  // Avec la civilité enregistrée, règle d'avant (une lettre déjà partie) : un nom plausible seulement (ni société, ni prénom
  // seul, ni la commune du chantier). Tour 13 : la civilité choisie vaut quand même, seule (« Madame, »).
  for (const [nom, civ] of [["BRICOLAGE", "monsieur"], ["Bricolage Muller", "madame"], ["Hoirie Dupont", "madame"], ["Commune", "monsieur"], ["Gérance Rochat", "madame"], ["Régie du Rhône", "monsieur"], ["Dupont Martin Favre", "madame"]] as const) {
    assert.equal(formuleDAppel(nom, civ, [], { choixDuPatron: false }), null, `${nom} (${civ})`);
    assert.equal(formuleDAppel(nom, civ), civ === "madame" ? "Madame," : "Monsieur,", `${nom} (${civ}), choisie`);
  }
  assert.equal(formuleDAppel("Pully", "monsieur", ["Pully"], { choixDuPatron: false }), null, "la commune du chantier");
  assert.equal(formuleDAppel("Pully", "monsieur", ["Pully"]), "Monsieur,", "la commune du chantier : la civilité seule");
  assert.equal(formuleDAppel("M. Pully", null, ["pully"]), null);
  assert.equal(formuleDAppel("Rochat", "madame", ["Pully"]), "Madame Rochat,");
  // La civilité enregistrée prime : même règle pour le nom ; une civilité contraire ou inconnue : rien.
  assert.equal(formuleDAppel("Dupont", "madame"), "Madame Dupont,");
  assert.equal(formuleDAppel("Anne DUPONT", "Madame"), "Madame DUPONT,");
  assert.equal(formuleDAppel("Mme Dupont", "madame"), "Madame Dupont,");
  assert.equal(formuleDAppel("M. Dupont", "madame"), null);
  assert.equal(formuleDAppel("Anne Dupont", "madame"), "Madame Dupont,", "tour 13 : prénom puis nom, la civilité choisie");
  assert.equal(formuleDAppel("Anne Dupont", "madame", [], { choixDuPatron: false }), null);
  assert.equal(formuleDAppel("Dupont", "maître"), null);
  assert.equal(formuleDAppel("Dupont SA", "monsieur"), "Monsieur,", "tour 13 : une société, la civilité choisie seule");
  assert.equal(formuleDAppel("Dupont SA", "monsieur", [], { choixDuPatron: false }), null);
  assert.equal(formuleDAppel("Dupont", null), null);
  assert.deepEqual(appliquerFormule(["Madame, Monsieur,", "Texte."], "M. Jean DUPONT"), ["Monsieur DUPONT,", "Texte."]);
  assert.deepEqual(appliquerFormule(["Madame, Monsieur,", "Texte."], "Dupont", "madame"), ["Madame Dupont,", "Texte."]);
  // Seule la formule générique change ; une autre formule et le reste du texte restent.
  assert.deepEqual(appliquerFormule(["Mesdames, Messieurs,", "Madame, Monsieur, encore."], "M. Jean Dupont"), ["Mesdames, Messieurs,", "Madame, Monsieur, encore."]);
  assert.deepEqual(appliquerFormule(["Madame, Monsieur,"], "Bureau SA"), ["Madame, Monsieur,"]);
});

// ——— Lot 4, corrections : aucun caractère perdu ni ajouté ———

const sansBlancs = (t: string) => t.replace(/\s+/g, "");
const longue = (milieu: string) =>
  `Objet : Essai de découpage. Madame, Monsieur, ${"Nous avons pris connaissance du projet de transformation de la maison. ".repeat(4)}${milieu} ${"Nous restons volontiers à votre disposition pour une visite du chantier. ".repeat(4)}Nous vous prions d'agréer, Madame, Monsieur, nos salutations distinguées.`;

test("découpage par positions : le texte recollé sans les blancs est identique, caractère pour caractère", () => {
  const lettres = [
    LETTRE_SEUL_TENANT,
    longue("Voir le dossier (annexe.). Ensuite nous verrons."),
    longue("Les travaux comprennent les sols, les murs, etc.). Puis la peinture."),
    longue("Notre contact est M. Dupont, joignable au bureau. Il viendra."),
    longue("La pièce mesure 5 m. Elle sera carrelée, p. ex. en grès cérame. La date est le 12. Novembre convient."),
    longue("Voir art. 12 du règlement, ch. 3, n° 4. Le Dr Martin confirme. Mme Exemple aussi."),
    longue("Le taux est de 3.5 %. « Cité entre guillemets. » Ensuite, la suite."),
  ];
  for (const t of lettres) {
    const { subject, paragraphs } = decouperLettre(t);
    assert.equal(sansBlancs([subject ?? "", ...paragraphs].join("")), sansBlancs(t), t.slice(80, 160));
  }
});

test("découpage : jamais après une abréviation, une initiale ou un nombre ; seulement entre deux phrases", () => {
  const { paragraphs } = decouperLettre(longue("Notre contact est M. Dupont et Mme Exemple, p. ex. pour la visite du 12. Novembre, art. 4, ch. 2, n° 3, etc. Le chantier suivra."));
  for (const p of paragraphs) {
    assert.doesNotMatch(p, /^(Dupont|Exemple|ex\.|Novembre|4,|2,|3,)/, p.slice(0, 30));
    assert.match(p, /^[A-ZÀ-Ý«"]|^Madame/, p.slice(0, 30));
  }
});

test("seul tenant sans « Madame, Monsieur, » : l'objet s'arrête à la première fin de phrase, il ne reste pas tout en gras", () => {
  const t = "Objet : rénovation de la villa. Nous vous écrivons au sujet du chantier à Lausanne. Nous restons à votre disposition.";
  const r = decouperLettre(t);
  assert.equal(r.subject, "Objet : rénovation de la villa.");
  assert.deepEqual(r.paragraphs, ["Nous vous écrivons au sujet du chantier à Lausanne.", "Nous restons à votre disposition."]);
  // Jamais après une abréviation : « M. Dupont » reste dans l'objet.
  assert.equal(decouperLettre("Objet : villa de M. Dupont à Pully. Nous vous écrivons.").subject, "Objet : villa de M. Dupont à Pully.");
  // Sans aucune fin de phrase : l'objet reste la ligne (rien n'est inventé).
  assert.equal(decouperLettre("Objet : offre pour la villa").subject, "Objet : offre pour la villa");
});

test("découpage : après « nombre + point » quand ce n'est ni une date ni un numéro ; aucun caractère perdu", () => {
  const phrase = (i: number) => `Nous avons parlé avec M. Dupont du chantier ${i}, à Lausanne, ch. des Vignes 3.`;
  const t = `Madame, Monsieur, ${Array.from({ length: 12 }, (_, i) => phrase(i)).join(" ")}`;
  const { paragraphs } = decouperLettre(t);
  assert.ok(paragraphs.length >= 3, `${paragraphs.length} paragraphes`);
  assert.ok(paragraphs.every((p) => p.length <= 500));
  assert.ok(paragraphs.slice(1, -1).every((p) => p.endsWith("Vignes 3.")), "coupé après « Vignes 3. »");
  assert.equal(sansBlancs(paragraphs.join("")), sansBlancs(t.replace("Madame, Monsieur,", "Madame, Monsieur,")));
  // Une année en fin de phrase se coupe ; une date, un article, un numéro jamais.
  const annees = `Madame, Monsieur, ${Array.from({ length: 12 }, (_, i) => `Le chantier ${i} commencera au printemps de l'année 2026.`).join(" ")}`;
  assert.ok(decouperLettre(annees).paragraphs.every((p) => p.length <= 500));
  for (const avant of ["le 12.", "art. 12.", "n° 4.", "p. 3.", "al. 2."]) {
    const x = `Madame, Monsieur, ${Array.from({ length: 30 }, () => `Voir ${avant} Ensuite`).join(" ")}`;
    assert.ok(decouperLettre(x).paragraphs.every((p) => !p.startsWith("Ensuite")), avant);
  }
});

test("objet d'une lettre d'un seul tenant : coupé après « n° 4. », « du 12.11.2026. », « art. 12. », jamais devant un mois ni après une abréviation (coupe.mts)", () => {
  const objet = (t: string) => decouperLettre(t).subject;
  assert.equal(objet("Objet : Mise à l'enquête n° 4. Nous avons vu votre projet. Nous vous proposons nos services."), "Objet : Mise à l'enquête n° 4.");
  assert.equal(objet("Objet : Mise à l'enquête FAO n° 45 du 12.11.2026. Nous avons vu votre projet."), "Objet : Mise à l'enquête FAO n° 45 du 12.11.2026.");
  assert.equal(objet("Objet : Construction d'une villa, art. 12. Nous avons vu."), "Objet : Construction d'une villa, art. 12.");
  assert.equal(objet("Objet : Mise à l'enquête du 12. Novembre 2026, villa. Nous avons vu votre projet."), "Objet : Mise à l'enquête du 12. Novembre 2026, villa.");
  assert.equal(objet("Objet : Rénovation de la ferme, St. Gallen. Nous avons vu."), "Objet : Rénovation de la ferme, St. Gallen.");
  assert.equal(objet("Objet : Agrandissement Dr. Favre. Nous avons vu votre projet."), "Objet : Agrandissement Dr. Favre.");
  // Aucun caractère perdu.
  const t = "Objet : Mise à l'enquête n° 4. Nous avons vu votre projet. Nous vous proposons nos services.";
  const r = decouperLettre(t);
  assert.equal(sansBlancs([r.subject, ...r.paragraphs].join("")), sansBlancs(t));
});

test("tour 13, 3 : la civilité choisie vaut — « Claire Dupont » + Madame → « Madame Dupont, », et la politesse suit ; une première ligne retouchée reste", async () => {
  const { appliquerFormule, avecLaCivilite } = await import("./mise-en-page");
  assert.equal(formuleDAppel("Claire Dupont", "madame"), "Madame Dupont,");
  assert.equal(formuleDAppel("Jean-Marc de Montmollin", "monsieur"), "Monsieur de Montmollin,");
  assert.equal(formuleDAppel("Claire Dupont"), null, "sans civilité choisie : la règle d'avant, « Madame, Monsieur, » reste");
  assert.equal(formuleDAppel("Claire Dupont", "madame", [], { choixDuPatron: false }), null, "une lettre déjà partie : la règle d'avant");
  const lettre = ["Objet : [Essai] Villa", "Madame, Monsieur,", "Nous avons pris connaissance du projet.", "Veuillez agréer, Madame, Monsieur, nos salutations distinguées."];
  assert.deepEqual(appliquerFormule(lettre, "Claire Dupont", "madame"), ["Objet : [Essai] Villa", "Madame Dupont,", "Nous avons pris connaissance du projet.", "Veuillez agréer, Madame, nos salutations distinguées."]);
  // La première ligne retouchée par le patron (ce n'est plus « Madame, Monsieur, ») : rien n'est remplacé, ni la politesse.
  const retouchee = ["Chère Madame,", "Nous avons pris connaissance du projet.", "Veuillez agréer, Madame, Monsieur, nos salutations distinguées."];
  assert.deepEqual(appliquerFormule(retouchee, "Claire Dupont", "madame"), retouchee);
  // L'e-mail : les séparations gardées, seules la formule et la politesse changent.
  const email = "Madame, Monsieur,\n\nNous avons pris connaissance du projet.\n\nRecevez, Madame, Monsieur, nos meilleures salutations.";
  assert.equal(avecLaCivilite(email, "Claire Dupont", "madame"), "Madame Dupont,\n\nNous avons pris connaissance du projet.\n\nRecevez, Madame, nos meilleures salutations.");
  assert.equal(avecLaCivilite(email, "Claire Dupont", null), email, "sans civilité : inchangé");
});
