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
  assert.equal(r.capital, "CHF 20 000");
  assert.equal(r.dateInscription, "2019-03-05");
  assert.deepEqual(r.publications.map((p) => [p.date, p.genre]), [["2024-05-02", "modification"], ["2019-03-08", "inscription"]]);
  assert.equal(r.publications[0].url, `${FOSC_API}/${ID_MODIF}/xml`);
  assert.ok(s.vues.every((u) => u.startsWith(`${FOSC_API}/`)), "seulement la Feuille officielle");
  assert.ok(s.vues[0].includes("keyword=CHE-123.456.789"));
  assert.ok(r.publications.every((p) => !/Bulle|Marly|Tafers|1980/.test(p.texte)));
});

test("FOSC : rien de publié, service muet ou n° IDE illisible : null, sans lever", async () => {
  const vide = service({ [`${FOSC_API}/xml?`]: liste([]) });
  assert.equal(await lireLaFosc(IDE, { fetch: vide.fetch }), null);
  const muet = service({});
  assert.equal(await lireLaFosc(IDE, { fetch: muet.fetch }), null);
  const casse = { fetch: (async () => Promise.reject(new Error("réseau"))) as typeof fetch };
  assert.equal(await lireLaFosc(IDE, casse), null);
  const jamais = service({});
  assert.equal(await lireLaFosc("pas un IDE", { fetch: jamais.fetch }), null);
  assert.equal(jamais.vues.length, 0);
});
