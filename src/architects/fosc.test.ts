import assert from "node:assert/strict";
import { test } from "node:test";
import { FOSC_API, capitalLisible, ideFosc, lireLaFosc, publicationLue, publicationsDeLaListe, texteFoscSansPrive } from "./fosc";

// La Feuille officielle suisse du commerce, sans aucune lecture réelle : le service est remplacé. Noms, lieux et numéros inventés.

const IDE = "CHE-123.456.789";
const ID_MODIF = "11111111-1111-4111-8111-111111111111";
const ID_INSCR = "22222222-2222-4222-8222-222222222222";
const ID_AUTRE = "33333333-3333-4333-8333-333333333333";

const liste = (pubs: { id: string; sous: string; date: string }[]) => `<bulk:bulk-export xmlns:bulk="https://shab.ch/bulk-export">
  <total>${pubs.length}</total>
  ${pubs.map((p) => `<publication ref="${FOSC_API}/${p.id}/xml"><meta><id>${p.id}</id><rubric>HR</rubric><subRubric>${p.sous}</subRubric><publicationDate>${p.date}</publicationDate></meta></publication>`).join("\n")}
</bulk:bulk-export>`;

const publication = (o: { id: string; sous: string; date: string; journal: string; uid?: string; capital?: string; texte: string }) => `<?xml version='1.0' encoding='UTF-8'?>
<HR02:publication xmlns:HR02="https://shab.ch/shab/HR02-export">
<meta><id>${o.id}</id><rubric>HR</rubric><subRubric>${o.sous}</subRubric><publicationDate>${o.date}</publicationDate></meta>
<content>
  <journalDate>${o.journal}</journalDate>
  <publicationText>${o.texte}</publicationText>
  <commonsNew>
    <company><name>Zorglub Architectes Sàrl</name><uid>${o.uid ?? IDE}</uid><seat>Fribourg</seat></company>
    ${o.capital ? `<capital><nominal>${o.capital}</nominal><paid>${o.capital}</paid></capital>` : ""}
  </commonsNew>
</content>
</HR02:publication>`;

const TEXTE_INSCRIPTION =
  "Zorglub Architectes Sàrl, à Fribourg, Rue de l'Essai 1, 1700 Fribourg, CHE-123.456.789. Nouvelle société à responsabilité limitée. Statuts du 03.03.2019. But: l'exploitation d'un bureau d'architecture. Capital: CHF 20'000, 00. Associés-gérants: Zorglub Pierre, de Bulle, à Marly, pour 100 parts de CHF 100, président, et Essai Anne, ressortissante française, à Villars-sur-Glâne, pour 100 parts de CHF 100, tous deux avec signature individuelle.";
const TEXTE_MODIF =
  "Zorglub Architectes Sàrl, à Fribourg, CHE-123.456.789 (FOSC du 08.03.2019). Inscription ou modification de personne(s): Essai Anne, de Bulle, à Marly, née le 01.02.1980, associée-gérante, avec signature individuelle. Eingetragene Person geändert: Muster Hans, von Bern, nun in Tafers, Gesellschafter, Einzelunterschrift.";

function service(pages: Record<string, string>) {
  const vues: string[] = [];
  const f = (async (url: string | URL) => {
    const u = String(url);
    vues.push(u);
    const cle = Object.keys(pages).find((k) => u.startsWith(k));
    return cle ? new Response(pages[cle], { status: 200 }) : new Response("introuvable", { status: 404 });
  }) as typeof fetch;
  return { fetch: f, vues };
}

test("FOSC : le n° IDE est revérifié avant d'entrer dans l'adresse", () => {
  assert.equal(ideFosc("CHE123456789"), IDE);
  assert.equal(ideFosc("CHE-123.456.789"), IDE);
  assert.equal(ideFosc("CHE-123.456.789&keyword=x"), null);
  assert.equal(ideFosc(null), null);
});

test("FOSC : le texte publié perd l'origine, le domicile, la nationalité, la naissance et l'adresse ; fonction, parts et signature restent", () => {
  const t = texteFoscSansPrive(TEXTE_INSCRIPTION);
  assert.match(t, /Zorglub Pierre, pour 100 parts de CHF 100, président, et Essai Anne, pour 100 parts de CHF 100, tous deux avec signature individuelle/);
  for (const prive of ["Bulle", "Marly", "Villars-sur-Glâne", "ressortissante", "Rue de l'Essai", "1700"]) assert.ok(!t.includes(prive), prive);
  assert.ok(!/But:/.test(t), "le but est retiré (déjà lu au registre ouvert)");
  const m = texteFoscSansPrive(TEXTE_MODIF);
  assert.match(m, /Essai Anne, associée-gérante, avec signature individuelle/);
  assert.match(m, /Muster Hans, Gesellschafter, Einzelunterschrift/);
  for (const prive of ["Bulle", "Marly", "née", "1980", "Bern", "Tafers"]) assert.ok(!m.includes(prive), prive);
});

test("FOSC : une phrase où il reste un texte privé est retirée entière", () => {
  const t = texteFoscSansPrive("Associé: Zorglub Pierre, associé, joignable au 026 000 12 34. Signature: Essai Anne, avec signature collective à deux.");
  assert.ok(!t.includes("026"));
  assert.match(t, /Essai Anne, avec signature collective à deux/);
});

test("FOSC : capital lisible, devise du texte", () => {
  assert.equal(capitalLisible("20000.00", "Capital: CHF 20'000"), "CHF 20 000");
  assert.equal(capitalLisible("100000", "Capital-actions: EUR 100'000"), "EUR 100 000");
  assert.equal(capitalLisible("abc", ""), null);
  assert.equal(capitalLisible("0", ""), null);
});

test("FOSC : la liste est triée, la plus récente d'abord ; une publication qui concerne une autre entreprise est écartée", () => {
  const l = publicationsDeLaListe(liste([{ id: ID_INSCR, sous: "HR01", date: "2019-03-08" }, { id: ID_MODIF, sous: "HR02", date: "2024-05-02" }]));
  assert.deepEqual(l.map((x) => x.id), [ID_MODIF, ID_INSCR]);
  assert.equal(publicationLue(publication({ id: ID_AUTRE, sous: "HR02", date: "2024-01-01", journal: "2023-12-28", uid: "CHE-999.999.999", texte: "Fusion." }), IDE, "u"), null);
});

test("FOSC : lue par le code, à la seule adresse du service : capital, inscription, publications nettoyées", async () => {
  const s = service({
    [`${FOSC_API}/xml?`]: liste([{ id: ID_MODIF, sous: "HR02", date: "2024-05-02" }, { id: ID_INSCR, sous: "HR01", date: "2019-03-08" }]),
    [`${FOSC_API}/${ID_MODIF}/xml`]: publication({ id: ID_MODIF, sous: "HR02", date: "2024-05-02", journal: "2024-04-29", capital: "20000.00", texte: TEXTE_MODIF }),
    [`${FOSC_API}/${ID_INSCR}/xml`]: publication({ id: ID_INSCR, sous: "HR01", date: "2019-03-08", journal: "2019-03-05", capital: "20000.00", texte: TEXTE_INSCRIPTION }),
  });
  const r = await lireLaFosc("CHE123456789", { fetch: s.fetch });
  assert.ok(r);
  assert.equal(r.etat, "lue");
  assert.deepEqual(r.capital, { valeur: "CHF 20 000", date: "2024-05-02", url: `${FOSC_API}/${ID_MODIF}/xml` });
  assert.deepEqual(r.inscription, { date: "2019-03-08", journal: "2019-03-05", url: `${FOSC_API}/${ID_INSCR}/xml` });
  assert.equal(r.radiation, null);
  assert.equal(r.faillite, null);
  assert.deepEqual(r.publications.map((p) => [p.date, p.genre]), [["2024-05-02", "modification"], ["2019-03-08", "inscription"]]);
  assert.equal(r.publications[0].url, `${FOSC_API}/${ID_MODIF}/xml`);
  assert.ok(s.vues.every((u) => u.startsWith(`${FOSC_API}/`)), "seulement la Feuille officielle");
  assert.ok(s.vues[0].includes("keyword=CHE-123.456.789"));
  assert.ok(r.publications.every((p) => !/Bulle|Marly|Tafers|1980/.test(p.texte)));
});

test("FOSC : « aucune » (le service répond, rien depuis 2018) se distingue de « muette » (pas de réponse) ; n° IDE illisible : rien demandé", async () => {
  const vide = service({ [`${FOSC_API}/xml?`]: liste([]) });
  assert.equal((await lireLaFosc(IDE, { fetch: vide.fetch }))?.etat, "aucune");
  const muet = service({});
  assert.equal((await lireLaFosc(IDE, { fetch: muet.fetch }))?.etat, "muette");
  const casse = { fetch: (async () => Promise.reject(new Error("réseau"))) as typeof fetch };
  assert.equal((await lireLaFosc(IDE, casse))?.etat, "muette");
  // La liste répond, aucune publication ne répond : muette ; elles répondent mais concernent une autre entreprise : aucune.
  const listeSeule = service({ [`${FOSC_API}/xml?`]: liste([{ id: ID_AUTRE, sous: "HR02", date: "2024-01-01" }]) });
  assert.equal((await lireLaFosc(IDE, { fetch: listeSeule.fetch }))?.etat, "muette");
  const autre = service({
    [`${FOSC_API}/xml?`]: liste([{ id: ID_AUTRE, sous: "HR02", date: "2024-01-01" }]),
    [`${FOSC_API}/${ID_AUTRE}/xml`]: publication({ id: ID_AUTRE, sous: "HR02", date: "2024-01-01", journal: "2023-12-28", uid: "CHE-999.999.999", texte: "Fusion." }),
  });
  assert.equal((await lireLaFosc(IDE, { fetch: autre.fetch }))?.etat, "aucune");
  const jamais = service({});
  assert.equal(await lireLaFosc("pas un IDE", { fetch: jamais.fetch }), null);
  assert.equal(jamais.vues.length, 0);
});

test("FOSC : radiation et faillite repérées (une révocation plus récente remplace la faillite)", async () => {
  const ID_RAD = "44444444-4444-4444-8444-444444444444";
  const faillite = (id: string, date: string, champ: string) =>
    publication({ id, sous: "HR02", date, journal: date, texte: "Zorglub Architectes Sàrl, à Fribourg." }).replace("</content>", `<transaction><update><changements><statusChanged><bankruptcy><${champ}>true</${champ}></bankruptcy></statusChanged></changements></update></transaction></content>`);
  const s = service({
    [`${FOSC_API}/xml?`]: liste([{ id: ID_RAD, sous: "HR03", date: "2025-06-01" }, { id: ID_MODIF, sous: "HR02", date: "2024-05-02" }]),
    [`${FOSC_API}/${ID_RAD}/xml`]: publication({ id: ID_RAD, sous: "HR03", date: "2025-06-01", journal: "2025-05-28", texte: "Zorglub Architectes Sàrl, à Fribourg. Radiation." }),
    [`${FOSC_API}/${ID_MODIF}/xml`]: faillite(ID_MODIF, "2024-05-02", "dissolution"),
  });
  const r = await lireLaFosc(IDE, { fetch: s.fetch });
  assert.deepEqual(r?.radiation, { date: "2025-06-01", url: `${FOSC_API}/${ID_RAD}/xml` });
  assert.deepEqual(r?.faillite, { date: "2024-05-02", url: `${FOSC_API}/${ID_MODIF}/xml`, etat: "prononcee" });
  const levee = service({
    [`${FOSC_API}/xml?`]: liste([{ id: ID_INSCR, sous: "HR02", date: "2025-01-10" }, { id: ID_MODIF, sous: "HR02", date: "2024-05-02" }]),
    [`${FOSC_API}/${ID_INSCR}/xml`]: faillite(ID_INSCR, "2025-01-10", "revocation"),
    [`${FOSC_API}/${ID_MODIF}/xml`]: faillite(ID_MODIF, "2024-05-02", "dissolution"),
  });
  assert.equal((await lireLaFosc(IDE, { fetch: levee.fetch }))?.faillite?.etat, "revoquee");
});


// I3 : la structure des vraies publications de faillite (relevée le 4.12.2026 sur trois publications de la Feuille officielle :
// une faillite prononcée, un jugement de faillite annulé, une procédure suspendue faute d'actif). Seule la structure est gardée ;
// raison sociale inventée, aucune personne.
const PUBLICATION_FAILLITE = (champ: string | null, texte: string) => `<?xml version='1.0' encoding='UTF-8'?>
<HR02:publication xmlns:HR02="https://shab.ch/shab/HR02-export">
<meta><id>${ID_MODIF}</id><rubric>HR</rubric><subRubric>HR02</subRubric><publicationDate>2026-11-20</publicationDate></meta>
<content>
  <journalDate>2026-11-17</journalDate>
  <publicationText>${texte}</publicationText>
  <commonsNew><company><name>Quidam Bâtisseurs SA</name><uid>${IDE}</uid><seat>Bulle</seat></company></commonsNew>
  <commonsActual><company><name>Quidam Bâtisseurs SA</name><uid>${IDE}</uid><seat>Bulle</seat></company></commonsActual>
  <transaction><update><changements>
    <others>false</others><nameChanged>false</nameChanged>
    <statusChanged>
      <bankruptcy>${["dissolution", "dismissal", "revocation", "cancellation", "summary"].map((c) => `<${c}>${c === champ}</${c}>`).join("")}</bankruptcy>
      <liquidation><dissolution><nonExceptional>false</nonExceptional></dissolution><revocation>false</revocation></liquidation>
    </statusChanged>
  </changements></update></transaction>
</content>
</HR02:publication>`;

test("I3 faillite, par la structure des vraies publications : prononcée, révoquée, suspendue", () => {
  const etat = (champ: string | null, texte: string) => publicationLue(PUBLICATION_FAILLITE(champ, texte), IDE, "u")?.faillite;
  assert.equal(etat("dissolution", "Quidam Bâtisseurs SA, à Bulle. La société est dissoute par suite de faillite prononcée par jugement du 10.11.2026."), "prononcee");
  assert.equal(etat("revocation", "Quidam Bâtisseurs SA, à Bulle. Le tribunal a annulé le jugement déclaratif de faillite. De ce fait, la dissolution de la société est révoquée."), "revoquee");
  assert.equal(etat("dismissal", "Quidam Bâtisseurs SA, à Bulle. La procédure de faillite a été suspendue faute d'actif par jugement du 21.09.2026."), "suspendue");
});

test("I3 faillite, sans la structure : le texte « révoquée », « suspendue », « clôturée » passe avant « prononcée »", () => {
  const etat = (texte: string) => publicationLue(PUBLICATION_FAILLITE(null, texte), IDE, "u")?.faillite;
  assert.equal(etat("La faillite prononcée le 10.11.2026 a été révoquée."), "revoquee");
  assert.equal(etat("La procédure de faillite ouverte le 10.11.2026 a été suspendue faute d'actif."), "suspendue");
  assert.equal(etat("Das Konkursverfahren wurde mangels Aktiven eingestellt."), "suspendue");
  assert.equal(etat("La procédure de faillite ayant été clôturée, la société est radiée d'office."), "cloturee");
  assert.equal(etat("La société est dissoute par suite de faillite prononcée par jugement du 10.11.2026."), "prononcee");
  assert.equal(etat("Faillite : voir la publication du tribunal."), "a_lire");
  assert.equal(etat("Modification des statuts."), null);
});

test("mineur 3 : le capital garde sa partie entière (20 000,50 ne devient pas 20 001,50)", () => {
  assert.equal(capitalLisible("20000.50", "Capital: CHF 20'000.50"), "CHF 20 000,50");
  assert.equal(capitalLisible("20000.99", ""), "CHF 20 000,99");
  assert.equal(capitalLisible("100000.00", ""), "CHF 100 000");
});
