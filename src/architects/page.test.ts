import assert from "node:assert/strict";
import { test } from "node:test";
import { MOTIFS, code, motifsAEcrire, phraseDuMotif } from "./motifs";
import { examinerLaPage, localiteDansLeTexte, mentionsDuNom, texteDeLaPage } from "./page";

// La vérification sur la page après la quatrième relecture (essai payant du 4.12.2026) : noms avec « & », entités HTML,
// marques de contact, succursales, cas légitimes, listes en div, localité stricte, motifs. Pages et noms inventés.

const examen = (html: string, valeur: string, o: { sorte?: "email" | "telephone"; nom?: string; site?: boolean; adresse?: string } = {}) => {
  const r = examinerLaPage({ html, nom: o.nom ?? "Dupont SA", sorte: o.sorte ?? "telephone", valeur, siteDuBureau: o.site ?? false, adresse: o.adresse ?? "Rue 2, 1700 Fribourg" });
  return "confiance" in r ? r.confiance : r.refus;
};

test("1. un nom avec « & », « + », « und » est reconnu sur la page, entités HTML comprises", () => {
  const t = (html: string, nom: string) => mentionsDuNom(texteDeLaPage(html), nom).length;
  assert.equal(t("<p>Schütz & Péclard SA</p>", "Schütz & Péclard SA"), 1);
  assert.equal(t("<p>Sch&uuml;tz &amp; P&eacute;clard SA</p>", "Schütz & Péclard SA"), 1);
  assert.equal(t("<p>Schuetz et Peclard</p>", "Schütz & Péclard SA"), 1);
  assert.equal(t("<p>Schütz Péclard</p>", "Schütz & Péclard SA"), 1, "sans liaison");
  assert.equal(t("<p>Müller und Partner AG</p>", "Müller & Partner AG"), 1);
  assert.equal(t("<p>Dupont + Fils</p>", "Dupont et Fils SA"), 1);
  assert.equal(texteDeLaPage("<p>&Eacute;cole &agrave; Mol&eacute;son, fa&ccedil;ade, l&rsquo;atelier, M&uuml;ller, &#233;t&#xE9;</p>"), " ecole a moleson, facade, l'atelier, mueller, ete ");
  // Le téléphone sur le site du bureau malgré un fax, pour un nom avec « & ».
  const site = `<h1>Sch&uuml;tz &amp; P&eacute;clard SA</h1><p>Rue 2, 1700 Fribourg</p><p>T&eacute;l. 026 000 12 34</p><p>Fax 026 000 12 35</p>`;
  assert.equal(examen(site, "026 000 12 34", { nom: "Schütz & Péclard SA", site: true }), "haute");
});

test("2. une classe « contact » sur un lien ne coupe pas ; sur la page entière, elle ne met pas tout « dans le contact »", () => {
  assert.equal(examen(`<ul><li><strong>Dupont SA</strong><br><a class="contact-phone" href="tel:+41260001234">026 000 12 34</a></li><li><strong>Voisin SA</strong></li></ul>`, "026 000 12 34"), "moyenne");
  const page = `<body class="page-contact"><h1>Dupont SA</h1><p>Rue 2, 1700 Fribourg</p>${"<p>Nos projets.</p>".repeat(12)}<p>Partenaire : Ingénieurs Martin SA, tél. 021 555 55 55</p><footer>Dupont SA — 026 000 12 34</footer></body>`;
  assert.equal(examen(page, "021 555 55 55", { site: true }), "plusieurs_numeros");
  assert.equal(examen(page, "026 000 12 34", { site: true }), "haute");
});

test("3. une page à trois succursales : seul le numéro de la succursale de la fiche passe", () => {
  const page = `<h2>Dupont SA Lausanne</h2><p>Avenue 1, 1003 Lausanne</p><p>Tél. 021 111 11 11</p>
    <h2>Dupont SA Fribourg</h2><p>Rue 2, 1700 Fribourg</p><p>Tél. 026 222 22 22</p>
    <h2>Dupont SA Sion</h2><p>Place 3, 1950 Sion</p><p>Tél. 027 333 33 33</p>`;
  for (const site of [false, true]) {
    assert.equal(examen(page, "026 222 22 22", { site }), site ? "haute" : "moyenne");
    assert.equal(examen(page, "021 111 11 11", { site }), "lieu_absent");
    assert.equal(examen(page, "027 333 33 33", { site }), "lieu_absent");
  }
});

test("4. cas légitimes : titre puis liste, liste de définitions, tableau à deux lignes, téléphone et fax sur le site", () => {
  const liste = `<h1>Dupont SA</h1><ul><li>Rue 2</li><li>1700 Fribourg</li><li>Tél. 026 000 12 34</li><li>Fax 026 000 12 35</li></ul>`;
  assert.equal(examen(liste, "026 000 12 34"), "moyenne");
  assert.equal(examen(liste, "026 000 12 35"), "fax");
  assert.equal(examen(liste, "026 000 12 34", { site: true }), "haute");
  assert.equal(examen(liste, "026 000 12 35", { site: true }), "fax");
  const dl = `<dl><dt>Dupont SA</dt><dd>Tél. 026 000 12 34</dd><dt>Voisin SA</dt><dd>Tél. 021 111 11 11</dd></dl>`;
  assert.equal(examen(dl, "026 000 12 34"), "moyenne");
  assert.equal(examen(dl, "021 111 11 11"), "coupure");
  assert.equal(examen(`<table><tr><td>Dupont SA</td></tr><tr><td>Tél. 026 000 12 34</td></tr></table>`, "026 000 12 34"), "moyenne", "la ligne « Tél. » sous le nom");
  assert.equal(examen(`<table><tr><td>Dupont SA</td></tr><tr><td>Voisin SA</td><td>021 111 11 11</td></tr></table>`, "021 111 11 11"), "coupure");
  // Strict hors du site du bureau : un autre nom s'intercale.
  assert.equal(examen(`<h1>Dupont SA</h1><ul><li>Bureau associé : Voisin SA, tél. 021 111 11 11</li></ul>`, "021 111 11 11"), "coupure");
});

test("sous un titre qui porte le nom, une entrée de liste ne passe que si elle commence par une étiquette (cinquième relecture)", () => {
  // Une page de résultats dont le titre porte le nom cherché, puis des entrées sans titre : le premier bureau listé n'est pas la fiche.
  const resultats =
    `<h1>Résultats pour « Dupont SA »</h1><ul>` +
    `<li>Bureau Martin — 1700 Fribourg — 026 300 00 00 — info@martin.ch</li>` +
    `<li>Atelier Voisin — 1700 Fribourg — 026 300 00 01 — info@voisin.ch</li></ul>`;
  assert.equal(examen(resultats, "026 300 00 00"), "coupure");
  assert.equal(examen(resultats, "info@martin.ch", { sorte: "email" }), "coupure");
  // L'entrée de la fiche a un titre mais pas de téléphone ; l'entrée suivante est celle d'un voisin.
  const annuaire = `<ul><li><h3>Dupont SA</h3><p>1700 Fribourg</p></li><li><strong>Bureau Martin</strong> 1950 Sion, Tél. 027 222 22 22</li></ul>`;
  assert.equal(examen(annuaire, "027 222 22 22"), "coupure");
  // Le site du bureau : son titre, puis la liste de l'équipe. Le mobile d'un collaborateur n'est pas le numéro du bureau.
  const equipe = `<h1>Dupont SA</h1><p>Rue 2, 1700 Fribourg</p><ul><li>Jean Exemple, associé, 079 000 00 00</li><li>Anne Exemple, architecte, 079 000 00 01</li></ul>`;
  assert.ok(["coupure", "plusieurs_numeros"].includes(examen(equipe, "079 000 00 00", { site: true })), "refusé, quel que soit le motif");
  assert.equal(examen(`<h1>Dupont SA</h1><p>Rue 2, 1700 Fribourg</p><ul><li>Jean Exemple, associé, 079 000 00 00</li></ul>`, "079 000 00 00", { site: true }), "coupure", "un seul numéro sur la page : c'est bien la coupure qui refuse");
  // L'architecte qui travaille seul : son mobile, écrit juste sous son nom ou dans le pied de page de son site, est bien le sien.
  assert.equal(examen(`<h1>Dupont SA</h1><p>Rue 2, 1700 Fribourg</p><p>Tél. 079 000 00 00</p>`, "079 000 00 00", { site: true }), "haute");
  assert.equal(examen(`<h1>Dupont SA</h1><p>Projets</p><footer>Dupont SA, Rue 2, 1700 Fribourg, 079 000 00 00</footer>`, "+41 79 000 00 00", { site: true }), "haute");
  // Un numéro fixe seul sur le site du bureau reste pris d'office.
  assert.equal(examen(`<h1>Dupont SA</h1><p>Rue 2, 1700 Fribourg</p><ul><li>026 000 12 34</li></ul>`, "026 000 12 34", { site: true }), "haute");
  // Le cas légitime reste : sous le titre, l'entrée qui commence par « Tél. ».
  assert.equal(examen(`<h1>Dupont SA</h1><ul><li>Rue 2</li><li>1700 Fribourg</li><li>Tél. 026 000 12 34</li></ul>`, "026 000 12 34", { site: true }), "haute");
  assert.equal(examen(`<li><h3>Dupont SA</h3><div class="contact"><p>026 000 12 34</p></div></li>`, "026 000 12 34"), "moyenne");
});

test("5. listes en div : une entrée de voisin coupe, un nom cité chez un voisin ne lui prend pas sa coordonnée, une mise en page ordinaire passe", () => {
  assert.equal(examen(`<div class="card">Dupont SA<br>Rue 2</div><div class="card">Voisin SA<br>021 111 11 11</div>`, "021 111 11 11"), "coupure");
  assert.equal(examen(`<div class="member-item"><h3>Voisin SA</h3><p>Successeur de Dupont SA</p><p>Tél. 021 111 11 11</p></div>`, "021 111 11 11"), "citation");
  assert.equal(examen(`<div class="result"><h3>Voisin SA</h3><p>En collaboration avec Dupont SA. Tél. 021 111 11 11</p></div>`, "021 111 11 11"), "citation");
  assert.equal(examen(`<div class="row"><div class="col-md-6"><h1>Dupont SA</h1></div><div class="col-md-6"><p>Tél. 026 000 12 34</p></div></div>`, "026 000 12 34"), "moyenne");
  assert.equal(examen(`<div class="content"><p>Dupont SA</p><p>Tél. 026 000 12 34</p></div>`, "026 000 12 34"), "moyenne", "un div ordinaire ne coupe pas");
});

test("6. la localité sur la page : numéro postal suivi de la localité ; seule, cinq lettres et pas un canton", () => {
  const t = (texte: string, adresse: string) => localiteDansLeTexte(texteDeLaPage(texte), adresse);
  assert.equal(t("<p>© 2024 Atelier</p>", "Rue 1, 2024 Saint-Aubin-Sauges"), false);
  assert.equal(t("<p>2024 Saint-Aubin</p>", "Rue 1, 2024 Saint-Aubin-Sauges"), true);
  assert.equal(t("<p>Prix : 1752.-</p>", "Route 3, 1752 Villars-sur-Glâne"), false);
  assert.equal(t("<p>1752 Villars-sur-Glâne</p>", "Route 3, 1752 Villars-sur-Glâne"), true);
  assert.equal(t("<p>Rue de la Gare</p>", "Route 1, 1673 Rue"), false);
  assert.equal(t("<p>Canton de Fribourg</p>", "Rue 2, 1700 Fribourg"), false);
  assert.equal(t("<p>1700 Fribourg</p>", "Rue 2, 1700 Fribourg"), true);
  assert.equal(t("<p>Bureau à Romont</p>", "Rue 1, 1680 Romont"), true);
  assert.equal(t("<p>Zürich</p>", "Strasse 1, 8001 Zürich"), false, "un nom de canton");
});

test("7. les motifs : une phrase par code ; aucun ne ressemble à une coordonnée (la règle de la base)", () => {
  for (const motif of Object.keys(MOTIFS) as (keyof typeof MOTIFS)[]) {
    for (const sorte of ["email", "telephone", "site", "service"] as const) {
      const c = code(sorte, motif);
      assert.ok(c.length >= 1 && c.length <= 60, c);
      assert.ok(!c.includes("@") && !/[0-9]{7}/.test(c.replace(/[\s.()/+-]/g, "")), c);
    }
  }
  assert.equal(phraseDuMotif("email:nom_absent"), "E-mail : le nom de la fiche n'est pas sur la page.");
  assert.equal(phraseDuMotif("telephone:fax"), "Téléphone : c'est un numéro de fax.");
  assert.equal(phraseDuMotif("inconnu:x"), "inconnu:x");
  assert.equal(motifsAEcrire(Array.from({ length: 30 }, (_, i) => `email:m${i}`)).length, 20);
  assert.deepEqual(motifsAEcrire(["email:fax", "email:fax"]), ["email:fax"]);
});

test("un e-mail au domaine du bureau, juste après le nom répété sur une page d'annuaire : gardé sans exiger la localité à côté", async () => {
  const { adresseDuDomaineDuBureau } = await import("./page");
  const o = { bureau: true, localites: new Set<string>() };
  assert.equal(adresseDuDomaineDuBureau("info@effi-essai.ch", "Effi Essai Sàrl", o), true);
  assert.equal(adresseDuDomaineDuBureau("info@gmail.com", "Effi Essai Sàrl", o), false);
  assert.equal(adresseDuDomaineDuBureau("info@effi-essai.ch", "Effi Essai", { bureau: false }), false);
  const page = `<h3>Effi Essai Sàrl</h3><p>Effi Essai Sàrl, filiale de Voisin SA, pose des panneaux.</p><p>www.effi-essai.ch info@effi-essai.ch</p>`;
  const r = (domaine: boolean) => {
    const x = examinerLaPage({ html: page, nom: "Effi Essai Sàrl", sorte: "email", valeur: "info@effi-essai.ch", siteDuBureau: false, adresse: "Rue 1, 2000 Neuchâtel", adresseDuDomaineDuBureau: domaine });
    return "confiance" in x ? x.confiance : x.refus;
  };
  assert.equal(r(true), "moyenne");
  assert.equal(r(false), "lieu_absent");
});
