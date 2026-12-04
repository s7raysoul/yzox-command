import assert from "node:assert/strict";
import { test } from "node:test";
import { QUESTION_MAX, lienChatGPT, lienClaude, questionPourAssistant } from "./question-assistant";
import { MOTIF_ASSISTANT, PROPOSITIONS_MAX, REPONSE_MAX, adressesDuTexte, morceauxAvecLiens, propositionsDuTexte, texteColle } from "./reponse-assistant";

// « Demander à ChatGPT / à Claude » et « Coller la réponse » (v4.13), sans aucun appel : noms, adresses et numéros inventés.

const bureau = { name: "Zorglub Architectes Sàrl", nature: "bureau", address: "Rue de l'Essai 1, 1700 Fribourg", canton: "FR", ide: "CHE123456789", website: "https://www.zorglub-architectes.ch/" };

test("la question d'un bureau : nom, adresse, canton, n° IDE, site ; contacts, registre (parts), taille, projets, sources, pas de devinette", () => {
  const q = questionPourAssistant(bureau);
  assert.match(q, /bureau d'architecture « Zorglub Architectes Sàrl » \(Rue de l'Essai 1, 1700 Fribourg, canton de Fribourg, Suisse, n° IDE CHE-123\.456\.789, site : https:\/\/www\.zorglub-architectes\.ch\/\)/);
  assert.match(q, /e-mail et le téléphone du bureau/);
  assert.match(q, /associés et gérants avec leurs parts/);
  assert.match(q, /taille du bureau et ses spécialités/);
  assert.match(q, /projets récents ou en cours en Suisse romande \(mises à l'enquête, concours\)/);
  assert.match(q, /donne la source \(l'adresse de la page\)/);
  assert.match(q, /Dis nettement ce que tu n'as pas trouvé plutôt que de deviner/);
  assert.ok(q.length <= QUESTION_MAX);
});

test("la question d'une personne (ou d'une fiche sans nature) : seulement des informations professionnelles, et elle le dit", () => {
  for (const nature of ["personne", null]) {
    const q = questionPourAssistant({ ...bureau, nature, name: "Zorglub Pierre", ide: null });
    assert.match(q, /informations professionnelles publiques/);
    assert.match(q, /aucune donnée privée/);
    assert.ok(!/parts/.test(q) && !/capital/.test(q), "pas de parts sociales pour une personne");
  }
});

test("la question : fiche sans adresse ni canton, caractères spéciaux et retours à la ligne dans le nom, longueur bornée", () => {
  const q = questionPourAssistant({ name: 'A&B "Atelier"\n«Ü» Sàrl\u0000', nature: "bureau", address: null, canton: null, website: "javascript:alert(1)" });
  assert.match(q, /« A&B Atelier Ü Sàrl » \(Suisse\)/);
  assert.ok(!q.includes("javascript"), "un site qui n'est pas http(s) n'entre pas");
  assert.ok(!/[\u0000-\u0009\u000b-\u001f]/.test(q));
  const long = questionPourAssistant({ ...bureau, name: "Z".repeat(5000), address: "R".repeat(5000) });
  assert.ok(long.length <= QUESTION_MAX);
  const u = new URL(lienChatGPT(long));
  assert.equal(u.origin + u.pathname, "https://chatgpt.com/");
  assert.equal(u.searchParams.get("q"), long);
  assert.ok(lienChatGPT(long).length < 6000);
  assert.equal(new URL(lienClaude(q)).searchParams.get("q"), q);
  assert.ok(lienClaude(q).startsWith("https://claude.ai/new?q="));
});

test("la question ne contient que les champs donnés (aucune note, aucun chantier, aucune entreprise du groupe)", () => {
  const f = { ...bureau, notes: "Interlocuteur : secret", chantiers: ["Chantier privé"], entreprise: "Mon Entreprise" } as typeof bureau;
  const q = questionPourAssistant(f);
  assert.ok(!/secret|Chantier privé|Mon Entreprise/.test(q));
});

// ——— Le texte collé ———

const REPONSE = `Voici ce que j'ai trouvé sur Zorglub Architectes Sàrl :
- E-mail : info@zorglub-architectes.ch (source : https://www.zorglub-architectes.ch/contact)
- Téléphone : +41 26 000 12 34
  Source : https://www.zorglub-architectes.ch/contact
- Site : https://www.zorglub-architectes.ch/
- Registre : https://www.zefix.ch/fr/search/entity/list/firm/123 (associé : Une Personne, 50 %)
- Autre numéro, vu sur local.ch : 026 000 99 99 https://www.local.ch/fr/d/fribourg/zorglub
- Mal formé : info@@x, 012 34
Je n'ai pas trouvé le capital.`;

test("texte collé : e-mail, numéro (source sur la ligne suivante), site ; registre et sites interdits jamais ; mal formés ignorés", () => {
  const r = propositionsDuTexte(REPONSE, { name: bureau.name, nature: "bureau", address: bureau.address });
  assert.deepEqual(r, [
    { sorte: "email", valeur: "info@zorglub-architectes.ch", url: "https://www.zorglub-architectes.ch/contact", motif: MOTIF_ASSISTANT },
    { sorte: "site", valeur: "https://www.zorglub-architectes.ch/", url: "https://www.zorglub-architectes.ch/contact", motif: MOTIF_ASSISTANT },
    { sorte: "telephone", valeur: "026 000 12 34", url: "https://www.zorglub-architectes.ch/contact", motif: MOTIF_ASSISTANT },
  ]);
});

test("texte collé : sans page citée, la coordonnée est proposée sans source ; une personne : rien de proposé", () => {
  assert.deepEqual(propositionsDuTexte("Tél. 026 000 12 34", { name: bureau.name, nature: "bureau", address: null }), [{ sorte: "telephone", valeur: "026 000 12 34", url: null, motif: MOTIF_ASSISTANT }]);
  assert.deepEqual(propositionsDuTexte(REPONSE, { name: "Zorglub Pierre", nature: "personne", address: null }), []);
  assert.deepEqual(propositionsDuTexte(REPONSE, { name: "Zorglub Pierre", nature: null, address: null }), []);
});

test("texte collé hostile : balises, caractères invisibles, trop long, trop de coordonnées — borné, jamais du HTML", () => {
  assert.equal(texteColle(42), null);
  assert.equal(texteColle("  \u0000 ​ "), null);
  const t = texteColle(`<script>alert(1)</script>‮ info@zorglub-architectes.ch`)!;
  assert.ok(t.startsWith("<script>") && !t.includes("‮"), "gardé tel quel, sans caractère de contrôle (affiché en texte brut)");
  assert.equal(texteColle("x".repeat(REPONSE_MAX + 500))!.length, REPONSE_MAX);
  const beaucoup = Array.from({ length: 40 }, (_, i) => `contact${i}@zorglub-architectes.ch`).join("\n");
  assert.equal(propositionsDuTexte(beaucoup, { name: bureau.name, nature: "bureau", address: null }).length, PROPOSITIONS_MAX);
  // Un lien « javascript: » ou vers une adresse privée n'est jamais un lien.
  const m = morceauxAvecLiens("voir javascript:alert(1) et http://localhost/x et https://www.zorglub-architectes.ch/a.");
  assert.deepEqual(
    m.filter((x) => "lien" in x),
    [{ lien: "https://www.zorglub-architectes.ch/a" }],
  );
  assert.equal(m.map((x) => ("lien" in x ? x.lien : x.texte)).join(""), "voir javascript:alert(1) et http://localhost/x et https://www.zorglub-architectes.ch/a.");
  assert.deepEqual(adressesDuTexte("(https://www.zorglub-architectes.ch/contact)."), ["https://www.zorglub-architectes.ch/contact"]);
});
