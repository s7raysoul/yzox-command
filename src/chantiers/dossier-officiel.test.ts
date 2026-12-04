import assert from "node:assert/strict";
import { test } from "node:test";
import { communeCartobroye, dossierOfficiel, type ProjetPourDossier } from "./dossier-officiel";

// « Ouvrir le dossier officiel » : une adresse construite d'un hôte fixe et d'un numéro vérifié, jamais un lien recopié.
const jour = "2026-12-04";
const p = (x: Partial<ProjetPourDossier> & { source: string }): ProjetPourDossier => ({ source_ref: "", commune: null, inquiry_end: null, raw: null, ...x });
const hote = (adresse: string | null | undefined) => (adresse ? new URL(adresse).host : null);

test("Fribourg : la recherche par n° FRIAC déjà remplie, pendant l'enquête", () => {
  const d = dossierOfficiel(p({ source: "fr_fo", source_ref: "2026-1-01404-O", commune: "La Brillaz", inquiry_end: "2026-12-18" }), jour);
  assert.equal(d?.adresse, "https://www.fr.ch/dime/seca/mises-a-lenquete-publique-des-demandes-de-permis-de-construire?dossier_number=2026-1-01404-O");
  assert.equal(d?.libelle, "Ouvrir le dossier officiel");
  assert.match(d?.aide ?? "", /^Le dossier complet, plans compris, pendant la durée de l'enquête/);
  assert.equal(d?.numeroACopier, undefined);
});

test("Fribourg : un avis sans n° FRIAC ouvre la liste de sa commune", () => {
  const d = dossierOfficiel(p({ source: "fr_fo", source_ref: "FO-2026-11-06-123075-4", commune: "Villars-sur-Glâne", inquiry_end: "2026-12-18" }), jour);
  assert.equal(hote(d?.adresse), "www.fr.ch");
  assert.equal(new URL(d!.adresse!).searchParams.get("commune"), "Villars-sur-Glâne");
  assert.match(d?.aide ?? "", /pas de n° FRIAC/);
});

test("Fribourg : le n° FRIAC de raw sert si la référence n'en est pas un", () => {
  const d = dossierOfficiel(p({ source: "fr_fo", source_ref: "FO-x", raw: { friac: "2026-4-00742-O" } }), jour);
  assert.equal(new URL(d!.adresse!).searchParams.get("dossier_number"), "2026-4-00742-O");
});

test("Fribourg : un numéro piégé n'entre jamais dans l'adresse", () => {
  const d = dossierOfficiel(p({ source: "fr_fo", source_ref: "2026-1-01404-O&x=<script>", commune: null }), jour);
  assert.equal(d?.adresse, "https://www.fr.ch/dime/seca/mises-a-lenquete-publique-des-demandes-de-permis-de-construire");
});

test("Fribourg : enquête finie, rien à ouvrir, la phrase le dit", () => {
  const d = dossierOfficiel(p({ source: "fr_fo", source_ref: "2026-1-01404-O", inquiry_end: "2026-11-20" }), jour);
  assert.equal(d?.adresse, null);
  assert.match(d?.aide ?? "", /finie depuis le 20 novembre/);
});

test("Neuchâtel : le géoportail sur l'enquête, jamais le lien enregistré (périmé le lendemain)", () => {
  const raw = {
    instance_id: 124828,
    lien_plan: "PLAN pas disponible",
    lien_dossier: "<a href=\"javascript:gOpenWindow('Dossier SATAC', 'https://sitn.ne.ch/satac3_dossiers?id=d0344224', 630);\">Cliquer ici</a>",
  };
  const d = dossierOfficiel(p({ source: "ne_sitn", source_ref: "124828", inquiry_end: "2026-12-07", raw }), jour);
  const u = new URL(d!.adresse!);
  assert.equal(u.origin + u.pathname, "https://sitn.ne.ch/theme/amenagement_territoire");
  assert.equal(u.searchParams.get("wfs_layer"), "at034_autorisation_construire_pendant");
  assert.equal(u.searchParams.get("wfs_instance_id"), "124828");
  assert.doesNotMatch(d!.adresse!, /satac3_dossiers|javascript/);
  assert.match(d?.aide ?? "", /Ville de Neuchâtel, plans compris/);
});

test("Neuchâtel : le plan de situation, ou l'avis seul", () => {
  const plan = dossierOfficiel(p({ source: "ne_sitn", source_ref: "1", raw: { instance_id: 1, lien_plan: '<a href="https://sitn.ne.ch/satac_document?id=x&doctype=plan">' } }), jour);
  assert.match(plan?.aide ?? "", /^Le plan de situation/);
  const avis = dossierOfficiel(p({ source: "ne_sitn", source_ref: "2", raw: { instance_id: 2, lien_plan: "PLAN pas disponible" } }), jour);
  assert.match(avis?.aide ?? "", /^L'avis.*sans les plans/);
});

test("Neuchâtel : un n° SATAC qui n'est pas fait de chiffres ne donne rien", () => {
  assert.equal(dossierOfficiel(p({ source: "ne_sitn", source_ref: "12a", raw: { instance_id: "12&a=1" } }), jour), null);
});

test("Genève : la fiche SAD Consult, et la phrase sur les plans à l'OAC", () => {
  const d = dossierOfficiel(p({ source: "ge_sitg", source_ref: "APA 348949/1" }), jour);
  assert.equal(d?.adresse, "https://app2.ge.ch/sadconsult/dossier/APA/348949/1");
  assert.match(d?.aide ?? "", /^La fiche du dossier, sans les plans\. À Genève, les plans se consultent à l'Office des autorisations de construire\.$/);
  assert.equal(dossierOfficiel(p({ source: "ge_sitg", source_ref: "DD ../1" }), jour), null);
});

test("Vaud, Broye : le plan public de Cartobroye pendant l'enquête", () => {
  const d = dossierOfficiel(p({ source: "vd_camac", source_ref: "250277", commune: "Valbroye", inquiry_end: "2027-01-03" }), jour);
  assert.equal(d?.adresse, "https://map.cartobroye.ch/PDC/250277_arch.pdf");
  assert.match(d?.aide ?? "", /Les plans de l'architecte/);
  assert.ok(communeCartobroye("CHÊNE-PÂQUIER"));
  assert.ok(communeCartobroye("chene paquier"));
});

test("Vaud, Broye : enquête finie, plus de plan en ligne", () => {
  const d = dossierOfficiel(p({ source: "vd_camac", source_ref: "252432", commune: "Valbroye", inquiry_end: "2026-11-26" }), jour);
  assert.equal(d?.adresse, null);
  assert.equal(d?.aide, "L'enquête est finie depuis le 26 novembre : les plans ne sont plus en ligne. Le dossier se demande au greffe de Valbroye.");
});

test("Vaud : ailleurs, ni Lausanne ni prestations.vd.ch, seulement le greffe", () => {
  for (const [commune, de] of [["Lausanne", "de Lausanne"], ["Savigny", "de Savigny"], ["Aubonne", "d'Aubonne"], [null, "de la commune"]] as const) {
    const d = dossierOfficiel(p({ source: "vd_camac", source_ref: "253643", commune, inquiry_end: "2026-12-06", raw: { NO_CAMAC: 253643 } }), jour);
    assert.equal(d?.adresse, null);
    assert.equal(d?.aide, `À Vaud, le dossier se consulte au greffe ${de} pendant l'enquête.`);
  }
});

test("simap et Valais : rien ici, le lien officiel existant reste", () => {
  assert.equal(dossierOfficiel(p({ source: "simap", source_ref: "123" }), jour), null);
  assert.equal(dossierOfficiel(p({ source: "vs_amtsblatt", source_ref: "123" }), jour), null);
});

test("jamais un hôte hors de la liste fixe", () => {
  const permis = new Set(["www.fr.ch", "sitn.ne.ch", "app2.ge.ch", "map.cartobroye.ch"]);
  const cas = [
    p({ source: "fr_fo", source_ref: "2026-1-00001-S" }),
    p({ source: "ne_sitn", source_ref: "5", raw: { instance_id: 5 } }),
    p({ source: "ge_sitg", source_ref: "DD 1/1" }),
    p({ source: "vd_camac", source_ref: "1", commune: "Lucens" }),
  ];
  for (const c of cas) assert.ok(permis.has(hote(dossierOfficiel(c, jour)?.adresse)!), c.source);
});
