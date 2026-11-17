import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { OfferContent } from "./draft";
import { CHAMP_LABELS, CHAMPS_SORTANTS, CROCHET_RE, passagesACompleter, lireTrou, nomDuTrou, remplirTrou, valeurDeFiche, type TrouChamp } from "./holes";

// Contenu factice du § 3.13, point 5 (supabase/tests/mise_en_couleur.sql), mot pour mot.
const EXEMPLE_SQL: OfferContent = {
  email_subject: "Objet [à compléter]",
  email_body:
    "Vous pouvez nous joindre au [à compléter] ou par e-mail à [à compléter]. Nous sommes basés à [à compléter].\n\nAvec nos salutations distinguées,\n[à compléter : interlocuteur, téléphone, e-mail]",
  cover_letter: "[à compléter : effectif engagé] et [À COMPLÉTER : téléphone]",
  approach: "Méthode [à compléter]",
  references_intro: "",
  documents_checklist: [{ item: "Attestation [à compléter]", status: "a_preparer", note: "[à compléter]" }],
  questions: ["Délai ? [à compléter]"],
  follow_up: "",
  internal_notes: ["Vérifier [à compléter]"],
  missing_info: [],
};

// Le même, avec des références, une seconde pièce et une seconde question : les 7 champs et les indices.
const EXEMPLE: OfferContent = {
  ...EXEMPLE_SQL,
  references_intro: "Références : [à compléter]",
  documents_checklist: [...EXEMPLE_SQL.documents_checklist, { item: "Extrait du registre [à compléter : date]", status: "a_verifier", note: "" }],
  questions: [...EXEMPLE_SQL.questions, "Variantes admises ?"],
};

/** Jetons des textes qui sortent, dans l'ordre de content_holes (champ, indice, rang). */
function jetonsSortants(content: OfferContent, kind: "offre" | "prise_de_contact") {
  const textes = (champ: TrouChamp): [number | null, string][] =>
    champ === "documents_checklist"
      ? content.documents_checklist.map((d, i) => [i, d.item])
      : champ === "questions"
        ? content.questions.map((q, i) => [i, q])
        : [[null, content[champ]]];
  return CHAMPS_SORTANTS[kind].flatMap((champ) =>
    textes(champ).flatMap(([indice, texte]) => passagesACompleter(texte).map((m, i) => ({ champ, indice, rang: i + 1, jeton: m.jeton }))),
  );
}

test("motif : les jetons de l'exemple, dans l'ordre de content_holes (prise de contact : 7, offre : 5)", () => {
  assert.deepEqual(
    jetonsSortants(EXEMPLE_SQL, "prise_de_contact").map((t) => [t.champ, t.indice, t.rang, t.jeton]),
    [
      ["email_subject", null, 1, "[à compléter]"],
      ["email_body", null, 1, "[à compléter]"],
      ["email_body", null, 2, "[à compléter]"],
      ["email_body", null, 3, "[à compléter]"],
      ["email_body", null, 4, "[à compléter : interlocuteur, téléphone, e-mail]"],
      ["cover_letter", null, 1, "[à compléter : effectif engagé]"],
      ["cover_letter", null, 2, "[À COMPLÉTER : téléphone]"],
    ],
  );
  // Ni les notes internes, ni la note d'une pièce, ni l'objet ou l'e-mail d'une offre.
  assert.deepEqual(
    jetonsSortants(EXEMPLE_SQL, "offre").map((t) => [t.champ, t.indice, t.rang]),
    [
      ["cover_letter", null, 1],
      ["cover_letter", null, 2],
      ["approach", null, 1],
      ["documents_checklist", 0, 1],
      ["questions", 0, 1],
    ],
  );
  assert.deepEqual(
    jetonsSortants(EXEMPLE, "offre").map((t) => [t.champ, t.indice]),
    [
      ["cover_letter", null],
      ["cover_letter", null],
      ["approach", null],
      ["references_intro", null],
      ["documents_checklist", 0],
      ["documents_checklist", 1],
      ["questions", 0],
    ],
  );
  // Sans crochet fermant, le jeton s'arrête en fin de ligne ; « [à  compléter] » (deux espaces) compte aussi.
  assert.deepEqual(passagesACompleter("A [a completer suite\nB [à  compléter]").map((m) => m.jeton), ["[a completer suite", "[à  compléter]"]);
});

test("motif et champs : les mêmes que la migration (content_holes, content_texts)", () => {
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261105100000_mise_en_couleur.sql"), "utf8");
  // Le découpage de content_holes (20261116190000, une seule passe) : celui de la dernière migration qui la définit ; tant que
  // 20261116190000 n'est pas dans cette branche, son motif recopié ici, tel qu'écrit dans la migration de l'agent de la base.
  const MOTIF_20261116190000 = String.raw`'([^\[]*)(\[[^\[\]\n]{0,200}\]?)(\(?)'`;
  assert.equal(CROCHET_RE.source, String.raw`\[[^\[\]\n]{0,200}\]?(\(?)`);
  const jeton = CROCHET_RE.source.replace(String.raw`(\(?)`, "");
  assert.ok(MOTIF_20261116190000.includes(String.raw`(${jeton})(\(?)`), "le même jeton que la base, et le « ( » d'un lien");
  const dossier = join(process.cwd(), "supabase/migrations");
  const derniere = readdirSync(dossier)
    .filter((f) => f.endsWith(".sql") && /create function public\.content_holes/i.test(readFileSync(join(dossier, f), "utf8")))
    .sort()
    .pop()!;
  if (derniere >= "20261116190000") assert.ok(readFileSync(join(dossier, derniere), "utf8").includes(MOTIF_20261116190000), `motif de ${derniere}`);
  const corps = sql.slice(sql.indexOf("create function public.content_texts"), sql.indexOf("create function public.content_holes"));
  const tableau = (re: RegExp) => [...(corps.match(re)?.[1].matchAll(/'([a-z_]+)'/g) ?? [])].map((m) => m[1]);
  const offre = tableau(/p_kind = 'offre' then array\[([^\]]+)\]/);
  const contact = tableau(/else array\[([^\]]+)\] end/);
  // Les deux listes de tableaux suivent l'ordre de lecture (ord_champ 6 puis 7) ; offre seulement.
  assert.deepEqual([...offre, "documents_checklist", "questions"], CHAMPS_SORTANTS.offre);
  assert.deepEqual(contact, CHAMPS_SORTANTS.prise_de_contact);
  assert.ok(corps.includes("select 6, 'documents_checklist'") && corps.includes("select 7, 'questions'"));
  assert.equal(Object.keys(CHAMP_LABELS).length, 7);
});

test("remplir : chacun des 7 champs, le reste du contenu identique", () => {
  const cas: [TrouChamp, number | null, number, string][] = [
    ["email_subject", null, 1, "[à compléter]"],
    ["email_body", null, 3, "[à compléter]"],
    ["cover_letter", null, 2, "[À COMPLÉTER : téléphone]"],
    ["approach", null, 1, "[à compléter]"],
    ["references_intro", null, 1, "[à compléter]"],
    ["documents_checklist", 1, 1, "[à compléter : date]"],
    ["questions", 0, 1, "[à compléter]"],
  ];
  for (const [champ, indice, rang, jeton] of cas) {
    const rempli = remplirTrou(EXEMPLE, { champ, indice, rang, jeton }, "  Réponse  ");
    assert.ok(rempli, champ);
    const { [champ]: change, ...reste } = rempli;
    const { [champ]: avant, ...resteAvant } = EXEMPLE;
    assert.deepEqual(reste, resteAvant, `reste du contenu, ${champ}`);
    assert.notDeepEqual(change, avant);
  }
  assert.equal(remplirTrou(EXEMPLE, { champ: "email_body", indice: null, rang: 3, jeton: "[à compléter]" }, "Moudon")?.email_body.split("\n")[0],
    "Vous pouvez nous joindre au [à compléter] ou par e-mail à [à compléter]. Nous sommes basés à Moudon.");
  const piece = remplirTrou(EXEMPLE, { champ: "documents_checklist", indice: 1, rang: 1, jeton: "[à compléter : date]" }, "2026");
  assert.deepEqual(piece?.documents_checklist, [EXEMPLE.documents_checklist[0], { item: "Extrait du registre 2026", status: "a_verifier", note: "" }]);
  assert.deepEqual(remplirTrou(EXEMPLE, { champ: "questions", indice: 0, rang: 1, jeton: "[à compléter]" }, "avant mars")?.questions, [
    "Délai ? avant mars",
    "Variantes admises ?",
  ]);
  // La lettre (champ sans indice) : le second jeton seul.
  assert.equal(
    remplirTrou(EXEMPLE, { champ: "cover_letter", indice: null, rang: 2, jeton: "[À COMPLÉTER : téléphone]" }, "021 000 00 00")?.cover_letter,
    "[à compléter : effectif engagé] et 021 000 00 00",
  );
  // L'objet de l'exemple ne bouge pas quand on remplit l'e-mail, et le contenu reçu n'est jamais modifié.
  assert.equal(EXEMPLE.email_subject, "Objet [à compléter]");
});

test("remplir : deux jetons identiques, rang 2 seulement", () => {
  const rempli = remplirTrou(EXEMPLE, { champ: "email_body", indice: null, rang: 2, jeton: "[à compléter]" }, "info@exemple.local");
  assert.equal(
    rempli?.email_body.split("\n")[0],
    "Vous pouvez nous joindre au [à compléter] ou par e-mail à info@exemple.local. Nous sommes basés à [à compléter].",
  );
});

test("remplir : refus (jeton absent ou changé, valeur vide, valeur avec un jeton, texte inexistant)", () => {
  const trou = { champ: "email_body" as const, indice: null, rang: 1, jeton: "[à compléter]" };
  assert.equal(remplirTrou(EXEMPLE, { ...trou, rang: 5 }, "x"), null);
  assert.equal(remplirTrou(EXEMPLE, { ...trou, rang: 4 }, "x"), null, "le 4e jeton n'est pas « [à compléter] »");
  assert.equal(remplirTrou({ ...EXEMPLE, email_body: "Tout est écrit." }, trou, "x"), null);
  assert.equal(remplirTrou(EXEMPLE, trou, ""), null);
  assert.equal(remplirTrou(EXEMPLE, trou, "   "), null);
  assert.equal(remplirTrou(EXEMPLE, trou, "voir [à compléter : plus tard]"), null);
  assert.equal(remplirTrou(EXEMPLE, trou, "voir [A completer]"), null);
  assert.equal(remplirTrou(EXEMPLE, { champ: "questions", indice: 7, rang: 1, jeton: "[à compléter]" }, "x"), null);
  assert.equal(remplirTrou(EXEMPLE, { champ: "questions", indice: null, rang: 1, jeton: "[à compléter]" }, "x"), null);
  assert.equal(remplirTrou(EXEMPLE, { champ: "approach", indice: 0, rang: 1, jeton: "[à compléter]" }, "x"), null);
});

test("retirer : la signature et le saut de ligne qui la précède disparaissent, rien d'autre", () => {
  const trou = { champ: "email_body" as const, indice: null, rang: 4, jeton: "[à compléter : interlocuteur, téléphone, e-mail]" };
  const retire = remplirTrou(EXEMPLE, trou, "", { retirer: true });
  assert.equal(
    retire?.email_body,
    "Vous pouvez nous joindre au [à compléter] ou par e-mail à [à compléter]. Nous sommes basés à [à compléter].\n\nAvec nos salutations distinguées,",
  );
  assert.deepEqual({ ...retire!, email_body: "" }, { ...EXEMPLE, email_body: "" });
  // Retirer ne demande pas de valeur, mais refuse toujours un jeton.
  assert.equal(remplirTrou(EXEMPLE, trou, "[à compléter]", { retirer: true }), null);
  // Au milieu d'une ligne, les blancs d'avant partent, la suite reste.
  assert.equal(
    remplirTrou({ ...EXEMPLE, email_body: "Cordialement,\n[à compléter]\nMS Charpente" }, { ...trou, rang: 1, jeton: "[à compléter]" }, "", { retirer: true })?.email_body,
    "Cordialement,\nMS Charpente",
  );
});

test("relire une ligne de draft_holes : champs connus, libellé vide en null", () => {
  const ligne = { champ: "cover_letter", indice: null, rang: 2, ordre: 7, jeton: "[à compléter]", libelle: null, contexte: "Nous sommes basés à ", champ_fiche: "localite" };
  assert.deepEqual(lireTrou({ ...ligne, draft_id: "d" }), { ...ligne, zone: null });
  // La zone rendue par la base (20261116130000) ; inconnue : null.
  assert.equal(lireTrou({ ...ligne, zone: "signature" })?.zone, "signature");
  assert.equal(lireTrou({ ...ligne, zone: "en-tete" })?.zone, null);
  // Les champs de la carte que la base relie depuis le lot 4 : le trou n'est plus perdu.
  for (const c of ["raison_sociale", "adresse", "npa_localite", "fonction"]) assert.equal(lireTrou({ ...ligne, champ_fiche: c })?.champ_fiche, c);
  assert.equal(lireTrou({ ...ligne, libelle: "  " })?.libelle, null);
  assert.equal(lireTrou({ ...ligne, indice: 0, champ: "questions" })?.indice, 0);
  assert.equal(lireTrou({ ...ligne, champ: "internal_notes" }), null);
  assert.equal(lireTrou({ ...ligne, champ_fiche: "site" }), null);
  assert.equal(lireTrou({ ...ligne, rang: 0 }), null);
  assert.equal(lireTrou({ ...ligne, indice: -1 }), null);
  assert.equal(lireTrou(null), null);
});

test("nom du trou : le libellé, coupé à 60 caractères, sinon le nom du champ", () => {
  assert.equal(nomDuTrou({ champ: "approach", libelle: "effectif engagé" }), "effectif engagé");
  assert.equal(nomDuTrou({ champ: "approach", libelle: null }), "organisation et méthodologie");
  assert.equal(nomDuTrou({ champ: "documents_checklist", libelle: " " }), "pièce à joindre");
  const long = `${"présentation de l'entreprise, ".repeat(15)}fin`;
  const nom = nomDuTrou({ champ: "cover_letter", libelle: long });
  assert.ok(nom.length <= 60, `${nom.length} caractères`);
  assert.ok(nom.endsWith("…") && long.startsWith(nom.slice(0, -1)));
});

test("valeur de la fiche : le champ du trou, jamais la signature", () => {
  const fiche = { signatory_name: "Marc Favre", phone: " 021 000 00 00 ", email: "info@exemple.local", base_locality: null };
  assert.equal(valeurDeFiche({ champ_fiche: "telephone" }, fiche), "021 000 00 00");
  assert.equal(valeurDeFiche({ champ_fiche: "email" }, fiche), "info@exemple.local");
  assert.equal(valeurDeFiche({ champ_fiche: "signataire" }, fiche), "Marc Favre");
  assert.equal(valeurDeFiche({ champ_fiche: "localite" }, fiche), null);
  assert.equal(valeurDeFiche({ champ_fiche: "signature" }, fiche), null);
  assert.equal(valeurDeFiche({ champ_fiche: null }, fiche), null);
});

test("tout crochet compte (20261116160000) : « [Nom du signataire] » se remplit par son rang et son texte exact, comme la base le rend", () => {
  const texte = "Madame, Monsieur,\n\nNous sommes [à compléter : raison sociale], voir [1] et [2, 3] ; [sic] ; [Essai] ; joignez-nous au [Téléphone].\n\nMeilleures salutations\n[Nom, fonction, téléphone – à compléter]\n[Nom du signataire]\n[]";
  const jetons = passagesACompleter(texte).map((m) => m.jeton);
  assert.deepEqual(jetons, ["[à compléter : raison sociale]", "[Téléphone]", "[Nom, fonction, téléphone – à compléter]", "[Nom du signataire]"], "ni [1], ni [2, 3], ni [sic], ni [Essai], ni [] vide (20261116190000)");
  const content = { ...EXEMPLE, email_body: texte };
  const rempli = remplirTrou(content, { champ: "email_body", indice: null, rang: 4, jeton: "[Nom du signataire]" }, "Jean Essai");
  assert.ok(rempli?.email_body.endsWith("[Nom, fonction, téléphone – à compléter]\nJean Essai\n[]"));
  // Le jeton attendu à ce rang n'y est plus (texte changé) : rien.
  assert.equal(remplirTrou(content, { champ: "email_body", indice: null, rang: 4, jeton: "[Fonction]" }, "x"), null);
});

test("tour 13, 7 : les passages d'une offre comptés comme la base (content_holes : lettre, méthodologie, références, pièces, questions)", async () => {
  const { passagesDeLOffre } = await import("./holes");
  const content = {
    cover_letter: "Objet : [Essai] Salle\n\nMadame, Monsieur,\n\nNous sommes [à compléter : raison sociale], [à compléter : localité de l'entreprise].\n\n[à compléter : pièces jointes à l'offre]",
    approach: "Organisation : [à compléter : chef de chantier].",
    references_intro: "Voir [ici](https://exemple.invalid) et [1].",
    documents_checklist: [
      { item: "Attestation [à compléter : caisse AVS]", status: "a_preparer", note: "[note non comptée]" },
      { item: "Extrait du registre", status: "dans_le_profil", note: "" },
    ],
    questions: ["Le délai [à compléter : date] est-il ferme ?", "Sans passage."],
    email_subject: "[ne compte pas pour une offre]",
    email_body: "",
  };
  // Les verdicts de la base locale (content_holes(…, 'offre'), lu en lecture seule le 17.11.2026) : 6, dont 3 dans la lettre.
  assert.deepEqual(passagesDeLOffre(content), { total: 6, parChamp: { cover_letter: 3, approach: 1, documents_checklist: 1, questions: 1 } });
});
