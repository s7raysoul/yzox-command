import assert from "node:assert/strict";
import { test } from "node:test";
import { ADRESSES_MAX, PAGES_MAX, adressesEvidentes, chercherSansIA, coordonneesDeLaPage, pagesUtiles, type PageLue } from "./adresse-evidente";
import type { Fiche, FichePrete } from "./coordonnees";

// L'étape sans IA, sans aucune page réelle : la lecture est remplacée. Noms, adresses et numéros inventés (domaines d'essai,
// adresses e-mail en .invalid quand elles ne servent pas à la règle du domaine, numéros d'essai).

const LOCALITES: ReadonlySet<string> = new Set(["fribourg", "lausanne", "bulle"]);
const bureau = { bureau: true, localites: LOCALITES };

const fiche = (plus: Partial<Fiche> = {}): Fiche => ({
  id: "a1",
  name: "Zorglub Architectes Sàrl",
  nature: "bureau",
  bureau_id: null,
  address: "Rue de l'Essai 1, 1700 Fribourg",
  canton: "FR",
  email: null,
  phone: null,
  website: null,
  website_provenance: null,
  email_checked_at: null,
  ne_plus_contacter: false,
  ...plus,
});
const prete = (f: Fiche = fiche(), plus: Partial<FichePrete> = {}): FichePrete => ({
  f,
  manque: [...(f.email ? [] : ["email" as const]), ...(f.phone ? [] : ["telephone" as const])],
  demande: ["email", "telephone"],
  emailDuBureau: null,
  localites: LOCALITES,
  consigne: null,
  ...plus,
});

const ACCUEIL = `<html><body><header><h1>Zorglub Architectes</h1><nav><a href="/projets">Projets</a><a href="/contact/">Contact</a>
<a href="https://www.zorglub-architectes.ch/impressum">Impressum</a><a href="/plan.pdf">Plan</a><a href="https://ailleurs.example.org/contact">Contact ailleurs</a></nav></header>
<p>Rue de l'Essai 1, 1700 Fribourg</p></body></html>`;
const CONTACT = `<html><body><h1>Contact</h1><address>Zorglub Architectes Sàrl<br>Rue de l'Essai 1<br>1700 Fribourg<br>
Tél. <a href="tel:+41260001234">026 000 12 34</a><br><a href="mailto:info@zorglub-architectes.ch">info@zorglub-architectes.ch</a></address>
<footer>Site réalisé par <a href="mailto:hello@agence-web.example.org">hello@agence-web.example.org</a></footer></body></html>`;

/** Une lecture remplacée : les pages données, le reste introuvable ; garde les adresses demandées. */
function lecteur(pages: Record<string, string>, redirections: Record<string, string> = {}) {
  const demandees: string[] = [];
  return {
    demandees,
    lire: async (url: string): Promise<PageLue> => {
      demandees.push(url);
      const final = redirections[url] ?? url;
      if (final in pages) return { html: pages[final], url: final };
      throw new Error("introuvable");
    },
  };
}

test("adresses évidentes : le nom collé, puis avec des tirets, puis ses mots distinctifs ; .ch puis .com ; jamais plus de 8", () => {
  const a = adressesEvidentes("Zorglub Architectes Sàrl", bureau);
  assert.deepEqual(a.slice(0, 3), ["https://www.zorglubarchitectes.ch/", "https://www.zorglub-architectes.ch/", "https://www.zorglub.ch/"]);
  assert.ok(a.includes("https://www.zorglub.com/"));
  assert.ok(a.length <= ADRESSES_MAX);
  assert.ok(a.every((u) => !/local\.ch|search\.ch|architectes\.ch\/$/.test(u.replace("zorglub-architectes.ch", "").replace("zorglubarchitectes.ch", ""))));
});

test("adresses évidentes : jamais pour une personne ni une fiche sans nature, jamais un nom sans mot distinctif, jamais un site interdit", () => {
  assert.deepEqual(adressesEvidentes("Zorglub Architectes Sàrl", { bureau: false, localites: LOCALITES }), []);
  // « Architectes SA » donnerait architectes.ch (interdit) : aucun mot distinctif, rien n'est essayé.
  assert.deepEqual(adressesEvidentes("Architectes SA", bureau), []);
  assert.deepEqual(adressesEvidentes("Bureau d'architecture Sàrl", bureau), []);
  // Une localité seule n'est pas le site d'un bureau (« fribourg.ch »).
  assert.ok(!adressesEvidentes("Atelier Fribourg SA", bureau).some((u) => u === "https://www.fribourg.ch/"));
});

test("pages utiles : contact, puis impressum, du même site ; pas un fichier, pas un autre site, PAGES_MAX − 1 au plus", () => {
  const p = pagesUtiles(ACCUEIL, "https://www.zorglub-architectes.ch/");
  assert.deepEqual(p, ["https://www.zorglub-architectes.ch/contact/", "https://www.zorglub-architectes.ch/impressum"]);
  assert.ok(p.length <= PAGES_MAX - 1);
});

test("coordonnées d'une page : liens mailto: et tel:, adresses écrites (at), sans images ni doublons", () => {
  const c = coordonneesDeLaPage(`<p>info (at) zorglub.ch</p><a href="mailto:info@zorglub.ch">écrire</a><img src="logo@2x.png"><p>+41 (0)26 000 12 34 / 026 000 12 34</p>`);
  assert.deepEqual(c.emails, ["info@zorglub.ch"]);
  assert.deepEqual(c.telephones, ["026 000 12 34"]);
});

test("sans IA : le site deviné, vérifié (nom et localité), puis sa page contact ; e-mail du domaine et téléphone gardés", async () => {
  const l = lecteur({ "https://www.zorglub-architectes.ch/": ACCUEIL, "https://www.zorglub-architectes.ch/contact/": CONTACT, "https://www.zorglub-architectes.ch/impressum": "<p>rien</p>" });
  const r = await chercherSansIA(prete(), { lire: l.lire, attendre: async () => undefined });
  assert.equal(r.site, "https://www.zorglub-architectes.ch/");
  assert.equal(r.siteDevine, true);
  assert.deepEqual(r.essayes, ["zorglubarchitectes.ch", "zorglub-architectes.ch"]);
  assert.equal(r.email?.valeur, "info@zorglub-architectes.ch");
  assert.equal(r.email?.url, "https://www.zorglub-architectes.ch/contact/");
  assert.equal(r.phone?.valeur, "026 000 12 34");
  assert.equal(r.email?.confiance, "haute");
  // L'adresse du bureau est gardée : celle de l'agence web du pied de page n'est même pas proposée (du bruit).
  assert.deepEqual(r.refusees, []);
  assert.ok(r.motifs.includes("site:evident_verifie"));
  // Jamais l'autre site, jamais le fichier.
  assert.ok(!l.demandees.some((u) => u.includes("ailleurs") || u.endsWith(".pdf")));
});

test("sans IA : une page d'accueil sans la localité de la fiche n'est pas son site ; rien n'est lu ensuite", async () => {
  const sansLieu = ACCUEIL.replace("1700 Fribourg", "1000 Lausanne");
  const l = lecteur({ "https://www.zorglub-architectes.ch/": sansLieu, "https://www.zorglub-architectes.ch/contact/": CONTACT });
  const r = await chercherSansIA(prete(), { lire: l.lire, attendre: async () => undefined });
  assert.equal(r.site, null);
  assert.equal(r.email, null);
  assert.ok(r.motifs.includes("site:evident_rien"));
  assert.ok(!l.demandees.includes("https://www.zorglub-architectes.ch/contact/"));
});

test("sans IA : une redirection vers un autre domaine qui n'est pas le site du bureau (hébergeur, annuaire) est refusée", async () => {
  const l = lecteur({ "https://zorglub.wixsite.com/": ACCUEIL }, { "https://www.zorglubarchitectes.ch/": "https://zorglub.wixsite.com/" });
  const r = await chercherSansIA(prete(), { lire: l.lire, attendre: async () => undefined });
  assert.equal(r.site, null);
});

test("sans IA : une personne n'a jamais d'adresse devinée ; son site cru (« manuel ») est lu", async () => {
  const personne = fiche({ name: "Zorglub Pierre", nature: "personne" });
  const l = lecteur({});
  const r = await chercherSansIA(prete(personne), { lire: l.lire, attendre: async () => undefined });
  assert.deepEqual(r.essayes, []);
  assert.deepEqual(l.demandees, []);
  const avecSite = fiche({ name: "Zorglub Architectes", nature: "personne", website: "https://www.zorglub-architectes.ch/", website_provenance: "manuel" });
  const l2 = lecteur({ "https://www.zorglub-architectes.ch/": ACCUEIL, "https://www.zorglub-architectes.ch/contact/": CONTACT });
  const r2 = await chercherSansIA(prete(avecSite), { lire: l2.lire, attendre: async () => undefined });
  assert.equal(r2.site, "https://www.zorglub-architectes.ch/");
  assert.equal(r2.siteDevine, false);
  assert.equal(r2.phone?.valeur, "026 000 12 34");
});

test("sans IA : un mobile d'une fiche qui n'est pas un bureau, pas confirmé, n'est ni gardé ni proposé", async () => {
  const avecSite = fiche({ name: "Zorglub Architectes", nature: null, website: "https://www.zorglub-architectes.ch/", website_provenance: "verifie" });
  const page = `<h1>Zorglub Architectes</h1><ul><li>Rue de l'Essai 1, 1700 Fribourg</li></ul><ul><li>Équipe : Une Personne</li><li>079 000 12 34</li><li>078 000 56 78</li></ul>`;
  const l = lecteur({ "https://www.zorglub-architectes.ch/": page });
  const r = await chercherSansIA(prete(avecSite), { lire: l.lire, attendre: async () => undefined });
  assert.equal(r.phone, null);
  assert.ok(!r.refusees.some((x) => x.sorte === "telephone"));
});

test("sans IA : le temps est borné ; une fois écoulé, plus aucune page ne part", async () => {
  let t = 0;
  const l = lecteur({});
  const lire = async (url: string) => {
    t += 30_000;
    return l.lire(url);
  };
  const r = await chercherSansIA(prete(), { lire, attendre: async () => undefined, maintenant: () => t });
  assert.ok(l.demandees.length <= 2, `${l.demandees.length} pages`);
  assert.equal(r.site, null);
});

test("sans IA : seule une adresse d'un autre domaine que le site : pas gardée, proposée (« autre domaine »)", async () => {
  const contact = CONTACT.replace(/<a href="mailto:info@zorglub-architectes.ch">info@zorglub-architectes.ch<\/a>/, "");
  const l = lecteur({ "https://www.zorglub-architectes.ch/": ACCUEIL, "https://www.zorglub-architectes.ch/contact/": contact });
  const r = await chercherSansIA(prete(), { lire: l.lire, attendre: async () => undefined });
  assert.equal(r.email, null);
  assert.deepEqual(r.refusees, [{ sorte: "email", valeur: "hello@agence-web.example.org", url: "https://www.zorglub-architectes.ch/contact/", motif: "autre_domaine" }]);
  assert.equal(r.phone?.valeur, "026 000 12 34");
});

// ——— Relecture : la preuve forte d'un site deviné (la rue de la fiche) ———

const ACCUEIL_HOMONYME = `<html><body><h1>Zorglub Électricité SA</h1><p>Zorglub, votre électricien</p><p>Avenue des Fils 9, 1700 Fribourg</p>
<a href="/contact">Contact</a></body></html>`;
const CONTACT_HOMONYME = `<html><body><h1>Zorglub Électricité SA</h1><address>Avenue des Fils 9<br>1700 Fribourg<br>Tél. 026 000 99 99<br>
<a href="mailto:info@zorglub.ch">info@zorglub.ch</a></address></body></html>`;

test("rue de l'adresse : abréviations, particules, avec ou sans numéro ; pas de rue (numéro postal seulement, case postale) : rien", async () => {
  const { rueSurLaPage } = await import("./adresse-evidente");
  const { texteDeLaPage } = await import("./page");
  const sur = (adresse: string, html: string) => rueSurLaPage(texteDeLaPage(html), adresse);
  assert.ok(sur("Route de l'Essai 35, 1000 Lausanne", "<p>Rte de l'Essai 35<br>1000 Lausanne</p>"));
  assert.ok(!sur("Route de l'Essai 35, 1000 Lausanne", "<p>Rte de l'Essai<br>1000 Lausanne</p>"), "le numéro de maison de la fiche doit suivre la rue");
  assert.ok(sur("Ch. des Essais 3, 1000 Lausanne", "Chemin des Essais 3, 1000 Lausanne"));
  assert.ok(!sur("Ch. des Essais 3, 1000 Lausanne", "Chemin des Essais 3"), "sans le numéro postal à côté : non");
  assert.ok(sur("Essaistrasse 5, 3000 Bern", "Essaistr. 5, 3000 Bern"));
  assert.ok(!sur("Avenue de l'Essai 4, 1950 Sion", "Avenue de la Gare 4, 1950 Sion"));
  assert.ok(!sur("1700 Fribourg", "1700 Fribourg"));
  assert.ok(!sur("Case postale 12, 1700 Fribourg", "Case postale 12"));
});

test("sans IA : l'homonyme d'une autre rue de la même ville (« Zorglub SA », électricien) : rien gardé, tout proposé « site deviné »", async () => {
  const f = fiche({ name: "Zorglub SA", address: "Rue de l'Essai 1, 1700 Fribourg" });
  const l = lecteur({ "https://www.zorglub.ch/": ACCUEIL_HOMONYME, "https://www.zorglub.ch/contact": CONTACT_HOMONYME });
  const r = await chercherSansIA(prete(f), { lire: l.lire, attendre: async () => undefined });
  assert.equal(r.site, null);
  assert.equal(r.email, null);
  assert.equal(r.phone, null);
  assert.equal(r.siteAVerifier, "https://www.zorglub.ch/");
  assert.deepEqual(
    r.refusees.map((x) => [x.sorte, x.valeur, x.motif]),
    [
      ["site", "https://www.zorglub.ch/", "devine_a_verifier"],
      ["email", "info@zorglub.ch", "devine_a_verifier"],
      ["telephone", "026 000 99 99", "devine_a_verifier"],
    ],
  );
  assert.ok(r.motifs.includes("site:evident_a_verifier") && !r.motifs.includes("site:evident_verifie"));
});

test("sans IA : le bon bureau, sa rue écrite sur la page contact : écrit (preuve forte)", async () => {
  const f = fiche({ name: "Zorglub SA", address: "Avenue des Fils 9, 1700 Fribourg" });
  const l = lecteur({ "https://www.zorglub.ch/": ACCUEIL_HOMONYME.replace("Avenue des Fils 9, ", ""), "https://www.zorglub.ch/contact": CONTACT_HOMONYME });
  const r = await chercherSansIA(prete(f), { lire: l.lire, attendre: async () => undefined });
  assert.equal(r.site, "https://www.zorglub.ch/");
  assert.equal(r.email?.valeur, "info@zorglub.ch");
  assert.equal(r.phone?.valeur, "026 000 99 99");
  assert.equal(r.siteAVerifier, null);
});

test("sans IA : une fiche sans rue (numéro postal et localité seulement) : jamais écrit, proposé", async () => {
  const f = fiche({ name: "Zorglub SA", address: "1700 Fribourg" });
  const l = lecteur({ "https://www.zorglub.ch/": ACCUEIL_HOMONYME, "https://www.zorglub.ch/contact": CONTACT_HOMONYME });
  const r = await chercherSansIA(prete(f), { lire: l.lire, attendre: async () => undefined });
  assert.equal(r.email, null);
  assert.equal(r.siteAVerifier, "https://www.zorglub.ch/");
  assert.ok(r.refusees.some((x) => x.sorte === "email" && x.motif === "devine_a_verifier"));
});

test("sans IA : un site déjà connu de la fiche (« manuel ») garde le comportement d'avant, sans exiger la rue", async () => {
  const f = fiche({ name: "Zorglub SA", address: "1700 Fribourg", website: "https://www.zorglub.ch/", website_provenance: "manuel" });
  const l = lecteur({ "https://www.zorglub.ch/": ACCUEIL_HOMONYME, "https://www.zorglub.ch/contact": CONTACT_HOMONYME });
  const r = await chercherSansIA(prete(f), { lire: l.lire, attendre: async () => undefined });
  assert.equal(r.email?.valeur, "info@zorglub.ch");
});

test("pages utiles : un lien mal encodé (« /offre-100%-sur-mesure ») ne fait jamais d'erreur", () => {
  const p = pagesUtiles(`<a href="/offre-100%-sur-mesure">Offre</a><a href="/contact-100%">Contact</a>`, "https://www.zorglub.ch/");
  assert.deepEqual(p, ["https://www.zorglub.ch/contact-100%"]);
});

test("sans IA : un nom qui ne donne aucune adresse (chiffres et mots du métier) le dit", async () => {
  const r = await chercherSansIA(prete(fiche({ name: "3B Architecture SA" })), { lire: lecteur({}).lire, attendre: async () => undefined });
  assert.deepEqual(r.essayes, []);
  assert.equal(r.sansEssai, "nom");
});

// ——— Second passage : la preuve de la rue ne se contourne plus ———

test("preuve de la rue : l'homonyme d'une autre ville qui « intervient à Lausanne » ne prouve rien", async () => {
  const { preuveDeLaRue } = await import("./adresse-evidente");
  const { texteDeLaPage } = await import("./page");
  const fiche = "Rue de la Gare 12, 1003 Lausanne";
  const homonyme = texteDeLaPage("<h1>Zorglub SA</h1><p>Rue de la Gare 5, 1110 Morges</p><p>Nous intervenons à Lausanne et environs.</p>");
  assert.equal(preuveDeLaRue(homonyme, fiche), false);
  // Une liste de chantiers d'un homonyme : « Rue de la Gare, Lausanne » dans ses références.
  const references = texteDeLaPage("<h2>Références</h2><ul><li>Transformation, Rue de la Gare, Lausanne</li><li>Villa, Morges</li></ul><p>Rue du Lac 3, 1110 Morges</p>");
  assert.equal(preuveDeLaRue(references, fiche), false);
  // Le bon bureau : rue, numéro et numéro postal ensemble.
  assert.equal(preuveDeLaRue(texteDeLaPage("<address>Zorglub SA<br>Rue de la Gare 12<br>1003 Lausanne</address>"), fiche), true);
  // Le bon numéro de rue mais un autre numéro postal : non.
  assert.equal(preuveDeLaRue(texteDeLaPage("Rue de la Gare 12, 1110 Morges"), fiche), false);
});

test("preuve de la rue : une fiche sans vraie rue (localité seule, case postale) n'a jamais de preuve", async () => {
  const { preuveDeLaRue, rueDeLaFiche } = await import("./adresse-evidente");
  const { texteDeLaPage } = await import("./page");
  assert.equal(rueDeLaFiche("1003 Lausanne"), null);
  assert.equal(rueDeLaFiche("Lausanne"), null);
  assert.equal(rueDeLaFiche("Grandvaux, 1091 Grandvaux"), null);
  assert.equal(rueDeLaFiche("Case postale 12, 1700 Fribourg"), null);
  assert.equal(preuveDeLaRue(texteDeLaPage("Lausanne, 1003 Lausanne"), "Lausanne, 1003 Lausanne"), false);
});

test("preuve de la rue : les formes du vérificateur (« ZI » / « Z.I. », abréviations, articles, rue sans son type)", async () => {
  const { preuveDeLaRue } = await import("./adresse-evidente");
  const { texteDeLaPage } = await import("./page");
  const t = (h: string) => texteDeLaPage(h);
  assert.equal(preuveDeLaRue(t("Z.I. d'In-Riaux 12, 1728 Rossens"), "ZI d'In-Riaux 12, 1728 Rossens"), true);
  assert.equal(preuveDeLaRue(t("ZI d'In-Riaux 12<br>1728 Rossens"), "Z.I. d'In-Riaux 12, 1728 Rossens"), true);
  assert.equal(preuveDeLaRue(t("Rte de Moncor 15 – 1752 Villars-sur-Glâne"), "Route du Moncor 15, 1752 Villars-sur-Glâne"), true, "articles et abréviation");
  assert.equal(preuveDeLaRue(t("Route du Petit-Moncor 15, 1752 Villars-sur-Glâne"), "Route de Moncor 15, 1752 Villars-sur-Glâne"), false, "un mot de plus");
  assert.equal(preuveDeLaRue(t("Ch. des Vignes 3, 1000 Lausanne"), "Chemin des Vignes 3, 1000 Lausanne"), true);
  assert.equal(preuveDeLaRue(t("Av. de la Gare 4, 1950 Sion"), "Avenue de la Gare 4, 1950 Sion"), true);
  assert.equal(preuveDeLaRue(t("Bahnhofstr. 5, 3000 Bern"), "Bahnhofstrasse 5, 3000 Bern"), true);
  assert.equal(preuveDeLaRue(t("Arsenaux 6 · 1700 Fribourg"), "Route des Arsenaux 6, 1700 Fribourg"), true, "sans son type : nom, numéro et numéro postal");
  assert.equal(preuveDeLaRue(t("Arsenaux 6 · 1003 Lausanne"), "Route des Arsenaux 6, 1700 Fribourg"), false);
  assert.equal(preuveDeLaRue(t("Arsenaux, 1700 Fribourg"), "Route des Arsenaux 6, 1700 Fribourg"), false, "sans le numéro");
});

test("rues : Grand-Rue, Cours, Clos, Square, Promenade, Esplanade ; numéros « 12-14 » et « 12a »", async () => {
  const { preuveDeLaRue, rueDeLaFiche } = await import("./adresse-evidente");
  const { texteDeLaPage } = await import("./page");
  for (const rue of ["Grand-Rue 1", "Cours de Rive 12", "Clos des Vignes 3", "Square du Château 4", "Promenade du Lac 5", "Esplanade des Nations 6"]) {
    assert.ok(rueDeLaFiche(`${rue}, 1003 Lausanne`), rue);
  }
  assert.equal(preuveDeLaRue(texteDeLaPage("Zorglub SA, Grand-Rue 1, 1003 Lausanne"), "Grand-Rue 1, 1003 Lausanne"), true);
  assert.equal(preuveDeLaRue(texteDeLaPage("Zorglub SA, Cours de Rive 12, 1003 Lausanne"), "Cours de Rive 12, 1003 Lausanne"), true);
  // « 12-14 » : le premier numéro ; la page peut écrire « 12-14 » ou « 12 ».
  assert.equal(rueDeLaFiche("Rue de la Gare 12-14, 1003 Lausanne")?.numero, "12");
  assert.deepEqual(rueDeLaFiche("Rue de la Gare 12-14, 1003 Lausanne")?.nom, ["gare"]);
  assert.equal(preuveDeLaRue(texteDeLaPage("Rue de la Gare 12-14, 1003 Lausanne"), "Rue de la Gare 12-14, 1003 Lausanne"), true);
  // « 12a » : écrit « 12a » ou « 12 a » ; pas « 12b ».
  assert.equal(rueDeLaFiche("Rue de la Gare 12a, 1003 Lausanne")?.numero, "12a");
  assert.equal(preuveDeLaRue(texteDeLaPage("Rue de la Gare 12 a, 1003 Lausanne"), "Rue de la Gare 12a, 1003 Lausanne"), true);
  assert.equal(preuveDeLaRue(texteDeLaPage("Rue de la Gare 12b, 1003 Lausanne"), "Rue de la Gare 12a, 1003 Lausanne"), false);
});

test("adresses évidentes : jamais faites du seul nom d'une personne ; le prénom est retiré, le nom de la société gardé", () => {
  const a = adressesEvidentes("Pierre Zorglub Bâtisseurs Sàrl", bureau);
  assert.ok(a.length > 0);
  for (const u of a) {
    assert.ok(!u.includes("pierre"), u);
    assert.notEqual(u, "https://www.zorglub.ch/", "pas le seul nom de la personne");
  }
  assert.ok(a.includes("https://www.zorglub-batisseurs.ch/") || a.includes("https://www.zorglubbatisseurs.ch/"));
  // Seulement un prénom et un nom : aucune adresse.
  assert.deepEqual(adressesEvidentes("Pierre Zorglub", bureau), []);
});

test("I4 : aucune adresse quand le nom n'est qu'un prénom et un nom possibles ; jamais d'adresse d'un seul mot de personne", () => {
  // Un prénom et un nom, dans un ordre ou l'autre, avec ou sans mot de métier : aucune adresse (la fiche garde « Voir sur Google »).
  for (const nom of ["Kevin Exemplo Architecte", "Exemplo Jean", "Exemplo Luc architecte", "Zorglub Martin Sàrl", "Atelier Martin", "Jean Exemplo Architectes SA"]) {
    assert.deepEqual(adressesEvidentes(nom, bureau), [], nom);
  }
  // « Prénom Nom Entreprise SA » : ni « prenom.ch », ni « prenom-nom-entreprise.ch », ni le seul nom ; jamais un seul mot.
  const a = adressesEvidentes("Pierre Zorglub Quidamex SA", bureau);
  for (const u of a) {
    assert.ok(!u.includes("pierre"), u);
    assert.ok(!/^https:\/\/www\.(?:zorglub|quidamex)\.(?:ch|com)\/$/.test(u), `un seul mot : ${u}`);
  }
  // Un seul mot propre, pas un prénom : l'adresse d'un mot reste (« Zorglub Architectes Sàrl » → zorglub.ch).
  assert.ok(adressesEvidentes("Zorglub Architectes Sàrl", bureau).includes("https://www.zorglub.ch/"));
});

test("I4 variante 2 : deux mots sans prénom gardent leurs adresses ; un mot court (3 caractères) aussi ; « mot-architectes.ch »", () => {
  const deux = adressesEvidentes("Quidamer Bidulex Architekten AG", bureau);
  assert.ok(deux.length > 0, "deux mots sans prénom connu");
  assert.ok(adressesEvidentes("QXZ Ingénieurs SA", bureau).includes("https://www.qxz.ch/"), "un mot propre de 3 caractères");
  const archi = adressesEvidentes("Zorglub Architectes Sàrl", bureau);
  for (const u of ["https://www.zorglub.ch/", "https://www.zorglub-architectes.ch/", "https://www.zorglubarchitectes.ch/"]) assert.ok(archi.includes(u), u);
  // La liste des prénoms est assez grande pour « Kevin », « Samir », « Anja ».
  for (const nom of ["Kevin Exemplo Architecte", "Samir Exemplo Architectes", "Exemplo Anja Architektur", "Bureau d'architecture Gérald Exemplo Sàrl"]) assert.deepEqual(adressesEvidentes(nom, bureau), [], nom);
});

test("C : une initiale compte comme un prénom ; un prénom composé dont une moitié est connue compte entier ; liste élargie", async () => {
  const { nomDePersonneSeul } = await import("./adresse-evidente");
  for (const nom of ["F. Exemplo SA", "Ch. Exemplo Sàrl", "J.-L. Exemplo architecte", "F Exemplo AG", "Th. Exemplo bureau d'architecte EPFL/SIA"]) {
    assert.deepEqual(adressesEvidentes(nom, bureau), [], nom);
    assert.ok(nomDePersonneSeul(nom), nom);
  }
  // « Jean-Louis Exemplo » : jamais « louis-exemplo.ch ».
  assert.deepEqual(adressesEvidentes("Jean-Louis Exemplo SA", bureau), []);
  for (const u of adressesEvidentes("Jean-Louis Exemplo Quidamex SA", bureau)) assert.ok(!/louis|jean/.test(u), u);
  for (const p of ["Nathan", "Louis", "Léo", "Jules", "Emma", "Léa", "Chloé", "Samuel", "Grégoire", "Grégory", "Jonathan", "Jérémy", "Thibault", "Bastien", "Florent", "Patrice", "Ariane", "Joëlle", "Mia", "Sven", "Steve", "Mehdi", "Hamza", "Alex", "Tom"]) {
    assert.deepEqual(adressesEvidentes(`${p} Exemplo Architectes`, bureau), [], p);
  }
  // Le « d » de « d'architecture » ou le « L » de « L'Arch » ne sont pas des initiales.
  assert.ok(adressesEvidentes("Atelier d'architecture Quidamex Sàrl", bureau).length > 0);
});

test("D : un nom de bureau qui est celui d'une personne : la lecture gratuite le dit", async () => {
  const { phraseDesEssais } = await import("./phrases");
  assert.equal(phraseDesEssais({ sansEssai: "nom_de_personne" }), "Le nom du bureau est celui d'une personne : aucune adresse de site n'est devinée.");
});

test("point 3 : une lettre seule n'est une initiale que devant un nom ; une société au nom de famille-prénom garde « nom-architectes.ch »", async () => {
  const { nomDePersonneSeul } = await import("./adresse-evidente");
  for (const nom of ["Groupe E Connect SA", "A Carré Architecture et aménagement SA", "Plan B Architectes", "Bureau A Sàrl", "Atelier X Architectes"]) {
    assert.ok(!nomDePersonneSeul(nom), nom);
  }
  assert.ok(adressesEvidentes("Groupe E Connect SA", bureau).length > 0);
  assert.ok(adressesEvidentes("A Carré Architecture et aménagement SA", bureau).length > 0);
  // « F Exemplo AG » reste une personne.
  assert.ok(nomDePersonneSeul("F Exemplo AG"));
  // Un nom de famille qui est aussi un prénom, avec un mot du métier ET une forme de société : une société.
  const kaspar = adressesEvidentes("Kaspar architectes EPFZ SA", bureau);
  assert.ok(kaspar.includes("https://www.kaspar-architectes.ch/"), kaspar.join(" "));
  assert.ok(!kaspar.includes("https://www.kaspar.ch/"), "jamais le nom seul");
  assert.ok(!nomDePersonneSeul("Kaspar architectes EPFZ SA"));
  // Sans forme de société, c'est toujours un prénom et un nom possibles.
  assert.deepEqual(adressesEvidentes("Kaspar Exemplo architectes", bureau), []);
});
