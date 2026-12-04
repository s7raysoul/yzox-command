import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DELAI_RESTE_MS,
  DELAI_ROMANDIE_MS,
  REGISTRE_URL,
  adresseDeLEntreprise,
  cantonsDeLaPortee,
  chercherAuRegistre,
  classerEntreprises,
  entrepriseParUid,
  lireReponseRegistre,
  motifDuMot,
  motsEnDebut,
  nomSansMention,
  mentionsDuNom,
  chercherAvecRepli,
  motsDuNom,
  oublierLeRegistre,
  requeteParUid,
  requeteRegistre,
  uidLisible,
  type EntrepriseRegistre,
} from "./registre";

// La lecture du registre du commerce, sans aucun appel réel : le service est remplacé par une doublure. Noms manifestement
// inventés (« Atelier Essai… », « Zorglub »), numéros IDE fictifs.

const ligne = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { type: "literal", value: v }]));
const reponse = (lignes: Record<string, string>[]) => ({ head: { vars: [] }, results: { bindings: lignes.map(ligne) } });
const IRI = (n: number) => `https://register.ld.admin.ch/zefix/company/${n}`;

test("motsDuNom : mots sans accents ni forme juridique, sans mots vides ; null sous trois lettres", () => {
  assert.deepEqual(motsDuNom("Atelier d'Architecture Zorglub Sàrl"), ["atelier", "architecture", "zorglub"]);
  assert.deepEqual(motsDuNom("Bérard & Fils SA"), ["berard", "fils"]);
  assert.deepEqual(motsDuNom("  MÜLLER  "), ["muller"]);
  assert.equal(motsDuNom("ab"), null);
  assert.equal(motsDuNom("de la"), null);
  assert.equal(motsDuNom("SA"), null);
  assert.equal(motsDuNom(""), null);
  // Cinq mots au plus, sans doublon.
  assert.deepEqual(motsDuNom("un deux trois quatre cinq six sept trois"), ["un", "deux", "trois", "quatre", "cinq"]);
});

test("motifDuMot : chaque lettre accentuable devient une classe fixe ; tout autre caractère est refusé", () => {
  assert.equal(motifDuMot("muller"), "m[uùûüú]ll[eéèêë]r");
  assert.equal(motifDuMot("b2"), "b2");
  for (const mauvais of ['a"b', "a\\b", "a.b", "a b", "A", "é", "a)", "a|b", ""]) {
    assert.throws(() => motifDuMot(mauvais), /refusé/, mauvais);
  }
});

test("requeteRegistre : rien du texte tapé ne passe tel quel (guillemets, accolades, barres obliques inverses)", () => {
  const injection = 'Zorglub" ) } ; DROP ALL ; SELECT * WHERE { ?s ?p ?o \\ #';
  const mots = motsDuNom(injection)!;
  const q = requeteRegistre(mots, { romandie: true });
  // Seuls les guillemets que la requête pose elle-même : autour des motifs, des cantons et des constantes.
  const litteraux = [...q.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  for (const l of litteraux) assert.match(l, /^[a-z0-9àâäáãåçéèêëîïíìñôöóòõøùûüúÿý[\]A-Za-z]*$/, l);
  assert.ok(!q.includes("DROP"));
  assert.ok(!q.includes("\\"));
  assert.match(q, /VALUES \?canton \{ "VD" "FR" "GE" "NE" \}/);
  assert.match(q, /REGEX\(\?nom, "z\[oôöóòõø\]rgl\[uùûüú\]b", "i"\)/);
  assert.match(q, /LIMIT 42$/);
});

test("cantonsDeLaPortee : un canton choisi, les quatre de l'application, ou les 22 autres ; un faux canton est refusé", () => {
  assert.deepEqual(cantonsDeLaPortee({ canton: "NE" }), ["NE"]);
  assert.deepEqual(cantonsDeLaPortee({ romandie: true }), ["VD", "FR", "GE", "NE"]);
  const reste = cantonsDeLaPortee({ reste: true });
  assert.equal(reste.length, 22);
  assert.ok(!reste.includes("VD") && reste.includes("ZH") && reste.includes("JU"));
  assert.throws(() => cantonsDeLaPortee({ canton: 'VD" }' as never }), /refusé/);
});

test("requeteParUid : seulement un numéro IDE bien formé", () => {
  assert.match(requeteParUid("CHE123456789"), /schema:value "CHE123456789"/);
  for (const mauvais of ["CHE-123.456.789", 'CHE123456789" }', "123456789", ""]) assert.throws(() => requeteParUid(mauvais), /refusé/);
});

test("lireReponseRegistre : une entreprise par numéro IDE, adresse sur une ligne, liquidation repérée, lignes douteuses écartées", () => {
  const lues = lireReponseRegistre(
    reponse([
      { e: IRI(1), nom: "Atelier Essai Zorglub Sàrl", canton: "VD", localite: "Lausanne", cp: "1003", rue: "c/o Fiduciaire Essai\nRue de l'Essai 1", uid: "CHE100000001", forme: "Société à responsabilité limitée" },
      { e: IRI(1), nom: "Atelier Essai Zorglub Sàrl", canton: "VD", uid: "CHE100000001", forme: "Société à responsabilité limitée" },
      { e: IRI(2), nom: "Zorglub Essai SA en liquidation", canton: "FR", uid: "CHE100000002" },
      { e: IRI(3), nom: "Sans numéro" },
      { e: "https://ailleurs.example/3", nom: "Mauvaise adresse", uid: "CHE100000003" },
      { e: IRI(4), nom: "Canton bizarre", canton: "XX", uid: "CHE100000004" },
    ]),
  )!;
  assert.equal(lues.length, 3);
  assert.deepEqual(lues[0], {
    uid: "CHE100000001",
    iri: IRI(1),
    nom: "Atelier Essai Zorglub Sàrl",
    forme: "Société à responsabilité limitée",
    rue: "c/o Fiduciaire Essai, Rue de l'Essai 1",
    codePostal: "1003",
    localite: "Lausanne",
    canton: "VD",
    enLiquidation: false,
    succursale: false,
    architecture: false,
  });
  assert.equal(lues[1].enLiquidation, true);
  assert.equal(lues[2].canton, null);
  assert.equal(lireReponseRegistre({ pas: "de résultats" }), null);
  assert.equal(lireReponseRegistre(null), null);
});

test("adresseDeLEntreprise et uidLisible : la forme du carnet et la forme officielle", () => {
  assert.equal(adresseDeLEntreprise({ rue: "Rue de l'Essai 1", codePostal: "1700", localite: "Fribourg" }), "Rue de l'Essai 1, 1700 Fribourg");
  assert.equal(adresseDeLEntreprise({ rue: null, codePostal: null, localite: "Bulle" }), "Bulle");
  assert.equal(adresseDeLEntreprise({ rue: null, codePostal: null, localite: null }), null);
  assert.equal(uidLisible("CHE106457290"), "CHE-106.457.290");
});

test("classerEntreprises : nom exact (sans la mention de liquidation), actives d'abord, puis Vaud, Fribourg, Genève, Neuchâtel, puis les autres, puis de A à Z", () => {
  const e = (nom: string, canton: EntrepriseRegistre["canton"], enLiquidation = false): EntrepriseRegistre => ({
    uid: `CHE${String(Math.abs([...nom].reduce((h, c) => h * 31 + c.charCodeAt(0), 7)) % 1e9).padStart(9, "0")}`,
    iri: IRI(9),
    nom,
    forme: null,
    rue: null,
    codePostal: null,
    localite: null,
    canton,
    enLiquidation,
    succursale: false,
    architecture: true,
  });
  const ordre = classerEntreprises(
    [e("Zorglub Bâtiments AG", "ZH"), e("Zorglub Essai Sàrl", "NE"), e("Atelier Zorglub", "GE"), e("Zorglub SA en liquidation", "VD", true), e("Zorglub", "TI"), e("Bureau Zorglub", "VD")],
    "Zorglub",
  ).map((x) => x.nom);
  // « Zorglub SA en liquidation » a la même clé que le nom tapé (la mention est retirée) : elle suit le nom exact actif.
  assert.deepEqual(ordre, ["Zorglub", "Zorglub SA en liquidation", "Bureau Zorglub", "Atelier Zorglub", "Zorglub Essai Sàrl", "Zorglub Bâtiments AG"]);
});

type Appel = { url: string; init: RequestInit };
const doublure = (repondre: (appel: Appel) => Promise<Response> | Response) => {
  const appels: Appel[] = [];
  const f = (async (url: string, init: RequestInit) => {
    appels.push({ url, init });
    return repondre({ url, init });
  }) as unknown as typeof fetch;
  return { f, appels };
};

test("chercherAuRegistre : une seule requête, adresse fixe, délai court, 20 au plus, `plus` au-delà ; la même recherche relue sort de la mémoire", async () => {
  oublierLeRegistre();
  const lignes = Array.from({ length: 25 }, (_, i) => ({ e: IRI(i + 1), nom: `Atelier Essai Zorglub ${i + 1}`, canton: "FR", uid: `CHE1000000${String(i + 10).padStart(2, "0")}` }));
  const { f, appels } = doublure(() => new Response(JSON.stringify(reponse(lignes)), { status: 200 }));
  const r = await chercherAuRegistre("Zorglub", { romandie: true }, { fetch: f });
  assert.equal(r.etat, "ok");
  if (r.etat !== "ok") return;
  assert.equal(r.entreprises.length, 20);
  assert.equal(r.plus, true);
  assert.equal(appels.length, 1);
  assert.equal(appels[0].url, REGISTRE_URL);
  assert.equal(appels[0].init.method, "POST");
  assert.ok(appels[0].init.signal instanceof AbortSignal);
  const corps = new URLSearchParams(String(appels[0].init.body)).get("query") ?? "";
  assert.match(corps, /REGEX\(\?nom, "z\[oôöóòõø\]rgl\[uùûüú\]b", "i"\)/);
  // La même recherche, relue (retour sur la page) : aucune requête de plus.
  await chercherAuRegistre("ZORGLUB", { romandie: true }, { fetch: f });
  assert.equal(appels.length, 1);
  // Une autre portée : une autre requête.
  await chercherAuRegistre("Zorglub", { canton: "FR" }, { fetch: f });
  assert.equal(appels.length, 2);
  assert.ok(DELAI_ROMANDIE_MS <= 6000 && DELAI_RESTE_MS <= 12000);
});

test("chercherAuRegistre : moins de trois lettres, rien ne part", async () => {
  oublierLeRegistre();
  const { f, appels } = doublure(() => new Response("{}"));
  assert.deepEqual(await chercherAuRegistre("ab", { romandie: true }, { fetch: f }), { etat: "trop-court" });
  assert.equal(appels.length, 0);
});

test("chercherAuRegistre : registre muet (délai, réseau, erreur HTTP, réponse illisible) : une valeur, jamais une exception, jamais gardée en mémoire", async () => {
  oublierLeRegistre();
  const delai = doublure(() => Promise.reject(Object.assign(new Error("délai"), { name: "TimeoutError" })));
  assert.deepEqual(await chercherAuRegistre("Zorglub", { romandie: true }, { fetch: delai.f }), { etat: "muet", raison: "delai" });
  const reseau = doublure(() => Promise.reject(new TypeError("fetch failed")));
  assert.deepEqual(await chercherAuRegistre("Zorglub", { romandie: true }, { fetch: reseau.f }), { etat: "muet", raison: "reseau" });
  const http = doublure(() => new Response("panne", { status: 503 }));
  assert.deepEqual(await chercherAuRegistre("Zorglub", { romandie: true }, { fetch: http.f }), { etat: "muet", raison: "reponse" });
  const illisible = doublure(() => new Response("<html>", { status: 200 }));
  assert.deepEqual(await chercherAuRegistre("Zorglub", { romandie: true }, { fetch: illisible.f }), { etat: "muet", raison: "reponse" });
  const forme = doublure(() => new Response(JSON.stringify({ autre: 1 }), { status: 200 }));
  assert.deepEqual(await chercherAuRegistre("Zorglub", { romandie: true }, { fetch: forme.f }), { etat: "muet", raison: "reponse" });
  // Rien n'a été gardé : la recherche suivante repart au registre.
  const ok = doublure(() => new Response(JSON.stringify(reponse([])), { status: 200 }));
  assert.deepEqual(await chercherAuRegistre("Zorglub", { romandie: true }, { fetch: ok.f }), { etat: "ok", entreprises: [], plus: false });
  assert.equal(ok.appels.length, 1);
});

test("entrepriseParUid : relue par son numéro ; introuvable, muet, ou numéro mal formé (rien ne part)", async () => {
  const une = doublure(() => new Response(JSON.stringify(reponse([{ e: IRI(7), nom: "Atelier Essai Zorglub", canton: "NE", uid: "CHE100000007" }])), { status: 200 }));
  const e = await entrepriseParUid("CHE100000007", { fetch: une.f });
  assert.ok(e && e !== "muet" && e.nom === "Atelier Essai Zorglub" && e.canton === "NE");
  const vide = doublure(() => new Response(JSON.stringify(reponse([])), { status: 200 }));
  assert.equal(await entrepriseParUid("CHE100000007", { fetch: vide.f }), null);
  const muet = doublure(() => Promise.reject(new TypeError("fetch failed")));
  assert.equal(await entrepriseParUid("CHE100000007", { fetch: muet.f }), "muet");
  const rien = doublure(() => new Response("{}"));
  assert.equal(await entrepriseParUid('CHE1" }', { fetch: rien.f }), null);
  assert.equal(rien.appels.length, 0);
});

test("nomSansMention : « en liquidation », « in Liquidation », « succursale de … », « Zweigniederlassung … » retirés", () => {
  assert.equal(nomSansMention("Atelier Essai Zorglub SA en liquidation"), "Atelier Essai Zorglub SA");
  assert.equal(nomSansMention("Zorglub Essai AG in Liquidation"), "Zorglub Essai AG");
  assert.equal(nomSansMention("Atelier Essai Zorglub SA, succursale de Genève"), "Atelier Essai Zorglub SA");
  assert.equal(nomSansMention("Zorglub Essai AG, Zweigniederlassung Bern"), "Zorglub Essai AG");
  assert.equal(nomSansMention("Succursale"), "Succursale");
});

test("lireReponseRegistre : l'activité « archit… » vient du nom ou du but rendu par le service ; la succursale est repérée", () => {
  const lues = lireReponseRegistre(
    reponse([
      { e: IRI(1), nom: "Zorglub Essai SA", uid: "CHE100000001", archit: "true" },
      { e: IRI(2), nom: "Zorglub Essai Architecture Sàrl", uid: "CHE100000002", archit: "false" },
      { e: IRI(3), nom: "Zorglub Essai Garage SA, succursale de Bulle", uid: "CHE100000003", archit: "false" },
    ]),
  )!;
  assert.deepEqual(lues.map((e) => [e.architecture, e.succursale]), [[true, false], [true, false], [false, true]]);
});

test("requeteRegistre : le but n'est jamais rapatrié, seul « archit » vrai ou faux revient", () => {
  const q = requeteRegistre(["zorglub"], { canton: "VD" });
  assert.match(q, /SELECT \?e \?nom \?canton \?localite \?cp \?rue \?uid \?forme \?archit WHERE/);
  assert.match(q, /BIND\(COALESCE\(REGEX\(\?but, "archit", "i"\), false\) AS \?archit\)/);
});

test("classerEntreprises : architectes d'abord, puis le mot tapé en début de mot avant le morceau de mot (« Itten » avant « Schmitten »)", () => {
  const e = (nom: string, architecture: boolean, uid: string): EntrepriseRegistre => ({
    uid, iri: IRI(1), nom, forme: null, rue: null, codePostal: null, localite: null, canton: "FR", enLiquidation: false, succursale: false, architecture,
  });
  const ordre = classerEntreprises(
    [e("Schmitten Essai Garage AG", false, "CHE100000001"), e("Itten Essai Boulangerie", false, "CHE100000002"), e("Bureau Schmitten Essai Architektur", true, "CHE100000003"), e("Atelier Itten Essai Architecture", true, "CHE100000004")],
    "itten",
  ).map((x) => x.nom);
  assert.deepEqual(ordre, ["Atelier Itten Essai Architecture", "Bureau Schmitten Essai Architektur", "Itten Essai Boulangerie", "Schmitten Essai Garage AG"]);
  assert.equal(motsEnDebut("Schmitten", ["itten"]), 0);
  assert.equal(motsEnDebut("L'Itten", ["itten"]), 1);
});

test("mentionsDuNom : liquidation et succursale reconnues seulement en fin de nom, après une virgule, un tiret ou entre parenthèses", () => {
  const cas: [string, string, boolean, boolean][] = [
    ["Atelier Essai SA en liquidation", "Atelier Essai SA", true, false],
    ["Atelier Essai SA, en liquidation", "Atelier Essai SA", true, false],
    ["Atelier Essai SA (en liquidation)", "Atelier Essai SA", true, false],
    ["Zorglub Essai Sàrl en liq.", "Zorglub Essai Sàrl", true, false],
    ["Zorglub Essai AG in Liquidation", "Zorglub Essai AG", true, false],
    ["Zorglub Essai SA in liquidazione", "Zorglub Essai SA", true, false],
    ["Experts en liquidation Essai SA", "Experts en liquidation Essai SA", false, false],
    ["Zorglub Essai SA, succursale de Bulle", "Zorglub Essai SA", false, true],
    ["Zorglub Essai AG, Zweigniederlassung Bern", "Zorglub Essai AG", false, true],
    ["Zorglub Essai AG - Niederlassung Basel", "Zorglub Essai AG", false, true],
    ["Zorglub Essai AG (Filiale Zürich)", "Zorglub Essai AG", false, true],
    ["Zorglub Essai AG Filiale", "Zorglub Essai AG", false, true],
    ["La Succursale Essai Sàrl", "La Succursale Essai Sàrl", false, false],
    ["Zorglub-Filiale Essai AG", "Zorglub-Filiale Essai AG", false, false],
    ["Zorglub Essai SA en liquidation, succursale de Bulle", "Zorglub Essai SA", true, true],
  ];
  for (const [nom, net, liquidation, succursale] of cas) assert.deepEqual(mentionsDuNom(nom), { net, liquidation, succursale }, nom);
  // Jamais un nom vidé.
  assert.equal(mentionsDuNom("Succursale").net, "Succursale");
  assert.equal(mentionsDuNom("en liquidation").net, "en liquidation");
});

test("chercherAvecRepli : « prénom nom » sans rien → relancé UNE fois avec le dernier mot seul, et c'est dit", async () => {
  oublierLeRegistre();
  const corps: string[] = [];
  const { f, appels } = doublure(({ init }) => {
    const q = new URLSearchParams(String(init.body)).get("query") ?? "";
    corps.push(q);
    // Le premier essai (deux mots) ne rend rien ; le second (un mot) rend une entreprise.
    const lignes = q.includes("REGEX(?nom, \"z[oôöóòõø]rgl[uùûüú]b\"") && !q.includes("&&") ? [{ e: IRI(1), nom: "Atelier Zorglub Essai", uid: "CHE100000001", canton: "FR", archit: "true" }] : [];
    return new Response(JSON.stringify(reponse(lignes)), { status: 200 });
  });
  const r = await chercherAvecRepli("Prénom Zorglub", { romandie: true }, { fetch: f });
  assert.equal(appels.length, 2);
  assert.deepEqual(r.repli, { mot: "Zorglub" });
  assert.equal(r.reponse.etat === "ok" && r.reponse.entreprises.length, 1);
  // Un seul mot sans rien : aucune relance.
  oublierLeRegistre();
  const vide = doublure(() => new Response(JSON.stringify(reponse([])), { status: 200 }));
  const seul = await chercherAvecRepli("Zorglubissime", { romandie: true }, { fetch: vide.f });
  assert.equal(vide.appels.length, 1);
  assert.equal(seul.repli, null);
  // Dernier mot trop court : aucune relance.
  oublierLeRegistre();
  const court = doublure(() => new Response(JSON.stringify(reponse([])), { status: 200 }));
  await chercherAvecRepli("Zorglubissime Li", { romandie: true }, { fetch: court.f });
  assert.equal(court.appels.length, 1);
});
