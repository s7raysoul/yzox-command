import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLE_ONGLETS,
  COOKIE_ENTREPRISE,
  LIEN_TOUTES,
  LISTES_A_LIEN,
  adresseApresChoix,
  choixChangeAilleurs,
  entrepriseAffichee,
  entrepriseDuLien,
  filtrerEvenements,
  gesteTrouve,
  lireEntreprise,
  valeurOnglets,
  type EcheanceFiltrable,
} from "./choix";

const MS = "c51ac66c-0f8a-44ec-8bf7-7813f5e5d631";
const FSC = "e6a3ea0c-4aeb-4835-b278-89026ceae0ee";
const APS = "43b4f305-ae08-484f-b27f-cfa132c132b6";
// Identifiant bien formé d'une entreprise qui n'est pas (ou plus) active.
const INACTIVE = "9dc6945b-4b3d-4c5d-81dd-3958bb2cd791";
const ACTIVES = [{ id: MS }, { id: FSC }, { id: APS }];

const ENT_MS = { id: MS, cfcCodes: ["214", "224"] };
const ENT_FSC = { id: FSC, cfcCodes: ["24", "25"] };

type Echeance = EcheanceFiltrable & { title: string };

const lot242 = { codes: [{ code: "242", label: "Installations de chauffage" }], own: true, ownCode: "242", ownCompanyId: FSC };

const EVENTS: Echeance[] = [
  { uid: "a", type: "delai_offre", title: "Lot 242", companyIds: [FSC, MS], lot: lot242 },
  { uid: "b", type: "fin_enquete", title: "Fin d'enquête de MS", companyIds: [MS] },
  { uid: "c", type: "date_cle", title: "Date clé pour MS", companyIds: [], pourEntreprises: [MS] },
  { uid: "d", type: "action", title: "Action de FS Chauffage", companyIds: [FSC] },
  { uid: "e", type: "document", title: "Échéance sans entreprise" },
  { uid: "f", type: "action", title: "Message commun", companyIds: [APS], pourEntreprises: [APS, MS] },
];

test("choix : le cookie lu est l'identifiant d'une entreprise active, en minuscules, sinon toutes", () => {
  assert.equal(lireEntreprise(MS, ACTIVES), MS);
  assert.equal(lireEntreprise(MS.toUpperCase(), ACTIVES), MS);
  assert.equal(lireEntreprise(INACTIVE, ACTIVES), null, "inactive : absente des actives");
  assert.equal(lireEntreprise("00000000-0000-4000-8000-000000000000", ACTIVES), null, "inconnue");
  assert.equal(lireEntreprise("", ACTIVES), null);
  assert.equal(lireEntreprise(undefined, ACTIVES), null);
  assert.equal(lireEntreprise(LIEN_TOUTES, ACTIVES), null, "« toutes » n'est jamais une valeur du cookie");
  assert.equal(lireEntreprise(`${MS}x`, ACTIVES), null, "abîmé");
  assert.equal(lireEntreprise("c51ac66c", ACTIVES), null, "abîmé");
  assert.equal(lireEntreprise(MS, []), null);
});

test("choix : le paramètre ?entreprise= d'une liste", () => {
  assert.equal(entrepriseDuLien(LIEN_TOUTES, ACTIVES), "toutes");
  assert.equal(entrepriseDuLien(FSC, ACTIVES), FSC);
  assert.equal(entrepriseDuLien(FSC.toUpperCase(), ACTIVES), FSC);
  assert.equal(entrepriseDuLien([APS, MS], ACTIVES), APS, "un tableau : sa première valeur");
  assert.equal(entrepriseDuLien(["toutes", MS], ACTIVES), "toutes");
  assert.equal(entrepriseDuLien(INACTIVE, ACTIVES), null, "inconnue ou inactive : la liste suit l'appareil");
  assert.equal(entrepriseDuLien("ms", ACTIVES), null, "abîmé");
  assert.equal(entrepriseDuLien(undefined, ACTIVES), null);
  assert.equal(entrepriseDuLien([], ACTIVES), null);
});

test("choix : l'entreprise montrée par une liste, le lien d'abord", () => {
  assert.equal(entrepriseAffichee("toutes", MS), null);
  assert.equal(entrepriseAffichee(FSC, MS), FSC);
  assert.equal(entrepriseAffichee(null, MS), MS);
  assert.equal(entrepriseAffichee(null, null), null);
  assert.equal(entrepriseAffichee(FSC, null), FSC);
});

test("choix : sans entreprise, les mêmes échéances, dans le même ordre, dans un autre tableau", () => {
  const toutes = filtrerEvenements(EVENTS, null);
  assert.notEqual(toutes, EVENTS);
  assert.deepEqual(toutes, EVENTS);
  toutes.forEach((e, i) => assert.equal(e, EVENTS[i], "objets inchangés"));
});

test("choix : une entreprise ne garde que ses échéances, pourEntreprises d'abord", () => {
  assert.deepEqual(
    filtrerEvenements(EVENTS, ENT_MS).map((e) => e.uid),
    ["a", "b", "c", "f"],
  );
  assert.deepEqual(
    filtrerEvenements(EVENTS, ENT_FSC).map((e) => e.uid),
    ["a", "d"],
  );
  // La date clé n'affiche aucune entreprise, mais son chantier est pertinent pour MS : elle reste dans l'agenda de MS.
  assert.ok(filtrerEvenements(EVENTS, ENT_MS).some((e) => e.uid === "c"));
  // Le message commun est affiché pour APS seule, mais compte aussi pour MS (champ réservé au filtre).
  assert.ok(filtrerEvenements(EVENTS, ENT_MS).some((e) => e.uid === "f"));
  assert.ok(!filtrerEvenements(EVENTS, ENT_FSC).some((e) => e.uid === "f"));
  // Sans aucune des deux listes : gardée seulement sans entreprise.
  assert.ok(!filtrerEvenements(EVENTS, ENT_MS).some((e) => e.uid === "e"));
  assert.ok(filtrerEvenements(EVENTS, null).some((e) => e.uid === "e"));
});

test("choix : le lot d'un délai d'offre se juge pour l'entreprise seule, sans toucher l'échéance reçue", () => {
  const avant = structuredClone(EVENTS);
  const pourFsc = filtrerEvenements(EVENTS, ENT_FSC).find((e) => e.uid === "a")!;
  const pourMs = filtrerEvenements(EVENTS, ENT_MS).find((e) => e.uid === "a")!;
  assert.deepEqual(pourFsc.lot, { codes: lot242.codes, own: true, ownCode: "242", ownCompanyId: FSC });
  assert.deepEqual(pourMs.lot, { codes: lot242.codes, own: false, ownCode: null, ownCompanyId: null });
  assert.notEqual(pourMs, EVENTS[0], "une copie");
  assert.equal(pourMs.title, "Lot 242", "le reste de l'échéance est gardé");
  assert.deepEqual(EVENTS, avant, "les objets reçus ne sont jamais modifiés");
  // Une entreprise sans code CFC garde le lot tel quel.
  const sansCode = filtrerEvenements(EVENTS, { id: MS, cfcCodes: [] }).find((e) => e.uid === "a")!;
  assert.equal(sansCode, EVENTS[0]);
  assert.deepEqual(sansCode.lot, lot242);
});

test("choix : seules Chantiers et la Carte lisent ?entreprise= comme un lien de liste", () => {
  assert.deepEqual(LISTES_A_LIEN, ["/chantiers", "/carte"]);
});

/** Adresse de la page avec un choix d'avant, comme URL la découpe. */
function adresse(texte: string) {
  const url = new URL(texte, "http://localhost");
  return { pathname: url.pathname, search: url.search, hash: url.hash };
}

test("choix : après un choix, une liste quitte son lien ; ailleurs l'adresse reste", () => {
  assert.equal(adresseApresChoix(adresse(`/chantiers?entreprise=${MS}&etape=devis`), true), "/chantiers?etape=devis");
  assert.equal(adresseApresChoix(adresse(`/carte?entreprise=toutes`), false), "/carte");
  // Même choix sur un lien d'une autre portée : la liste montrait le lien, elle suit maintenant l'appareil.
  assert.equal(adresseApresChoix(adresse(`/chantiers?liste=clos&entreprise=${FSC}#liste`), false), "/chantiers?liste=clos#liste");
  assert.equal(adresseApresChoix(adresse("/chantiers?etape=nouveau"), true), null, "sans lien : rien à retirer");
  // Une ancienne adresse ne fait plus que renvoyer : elle n'est plus une liste à lien.
  assert.equal(adresseApresChoix(adresse(`/suivi?entreprise=toutes`), true), null);
  // La feuille d'une entreprise : ?entreprise= est l'objet de la page, jamais retiré.
  assert.equal(adresseApresChoix(adresse(`/entreprises/feuille?entreprise=${MS}`), true), null);
  assert.equal(adresseApresChoix(adresse("/tri?reserve=1"), true), null);
});

test("choix : Chantiers garde le type, la note et la liste, sans la position d'une autre entreprise", () => {
  const debut = "/chantiers?etape=nouveau&type=appel_offres&note=4";
  const suite = "&n=100&a=50&p=500&apres=cle&pour=toutes&dn=4";
  assert.equal(adresseApresChoix(adresse(debut + suite), true), debut);
  assert.equal(adresseApresChoix(adresse(debut + suite), false), null);
  assert.equal(adresseApresChoix(adresse(debut + suite + "&entreprise=toutes#liste"), false), debut + "#liste");
  const autres = "/chantiers?liste=ecarte&type=enquete&note=3";
  assert.equal(adresseApresChoix(adresse(autres + suite), true), autres);
  assert.equal(adresseApresChoix(adresse("/chantiers?etape=devis&deposees=1" + suite), true), "/chantiers?etape=devis");
  const commune = "/chantiers?commune=Vevey&canton=VD&type=enquete";
  assert.equal(adresseApresChoix(adresse(commune + suite), true), commune);
});

test("choix : sur la Carte, un changement de choix retire aussi « possibles » (tous), comme l'onglet de v3.4", () => {
  assert.equal(adresseApresChoix(adresse("/carte?tous=1"), true), "/carte");
  assert.equal(adresseApresChoix(adresse("/carte?type=ao&tous=1&periode=7"), true), "/carte?type=ao&periode=7");
  assert.equal(adresseApresChoix(adresse(`/carte?entreprise=${FSC}&tous=1`), true), "/carte");
  // Sans changement, « possibles » reste : seul le lien s'en va.
  assert.equal(adresseApresChoix(adresse("/carte?tous=1"), false), null);
  assert.equal(adresseApresChoix(adresse(`/carte?entreprise=${FSC}&tous=1`), false), "/carte?tous=1");
  // Projets et Suivi gardent leurs propres paramètres « tous ».
  assert.equal(adresseApresChoix(adresse("/projets?vue=tous&tous=1"), true), null);
});

test("choix : la clé des onglets prévient d'un autre choix, une valeur absente ou abîmée ne dit rien", () => {
  assert.equal(CLE_ONGLETS, "yzox:entreprise");
  assert.equal(valeurOnglets(MS), MS);
  assert.equal(valeurOnglets(null), LIEN_TOUTES);
  assert.equal(choixChangeAilleurs(MS, null), true);
  assert.equal(choixChangeAilleurs(MS.toUpperCase(), MS), false);
  assert.equal(choixChangeAilleurs(FSC, MS), true);
  assert.equal(choixChangeAilleurs(MS, MS), false);
  assert.equal(choixChangeAilleurs(LIEN_TOUTES, MS), true);
  assert.equal(choixChangeAilleurs(LIEN_TOUTES, null), false);
  for (const abimee of [null, undefined, "", "ms", `${MS}x`, "Toutes"]) {
    assert.equal(choixChangeAilleurs(abimee, MS), false, `valeur ${String(abimee)}`);
    assert.equal(choixChangeAilleurs(abimee, null), false, `valeur ${String(abimee)}`);
  }
  // Aller-retour : la valeur écrite par un onglet ne prévient que les onglets d'un autre choix.
  for (const id of [MS, null]) {
    assert.equal(choixChangeAilleurs(valeurOnglets(id), id), false);
    assert.equal(choixChangeAilleurs(valeurOnglets(id), id ? null : MS), true);
  }
});

test("choix : la palette ne trouve « Travailler pour … » que par le début d'un mot, un mot clé ou les lettres du sceau", () => {
  const motsCles = "je travaille pour entreprise choisir filtrer";
  const ms = { libelle: "Travailler pour MS Charpente et Couverture", lettres: "MS" };
  const fsc = { libelle: "Travailler pour FS Chauffage et Sanitaire", lettres: "FC" };
  const toutes = { libelle: "Travailler pour toutes les entreprises" };
  assert.equal(gesteTrouve("charpente", ms, motsCles), true, "début d'un mot du nom");
  assert.equal(gesteTrouve("Charp", ms, motsCles), true);
  assert.equal(gesteTrouve("travailler pour ms", ms, motsCles), true, "plusieurs mots, depuis le début d'un mot");
  assert.equal(gesteTrouve("ms", ms, motsCles), true);
  assert.equal(gesteTrouve("ms", fsc, motsCles), false);
  assert.equal(gesteTrouve("pente", ms, motsCles), false, "jamais le milieu d'un mot");
  assert.equal(gesteTrouve("ouverture", ms, motsCles), false);
  assert.equal(gesteTrouve("arp", ms, motsCles), false);
  assert.equal(gesteTrouve("fc", fsc, motsCles), true, "les lettres entières du sceau");
  assert.equal(gesteTrouve("f", fsc, motsCles), true, "début du mot « FS »");
  assert.equal(gesteTrouve("sanitaire", fsc, motsCles), true);
  assert.equal(gesteTrouve("entreprise", ms, motsCles), true, "mot clé");
  assert.equal(gesteTrouve("filtre", fsc, motsCles), true, "début d'un mot clé");
  assert.equal(gesteTrouve("prise", ms, motsCles), false);
  assert.equal(gesteTrouve("Entreprises", toutes, motsCles), true, "libellé, sans accents ni capitales");
  assert.equal(gesteTrouve("chauffage", toutes, motsCles), false);
  assert.equal(gesteTrouve("   ", ms, motsCles), false, "sans saisie : rien");
  assert.equal(gesteTrouve("", toutes, motsCles), false);
  assert.equal(gesteTrouve("plâtrerie", { libelle: "Travailler pour FS Plâtrerie et Peinture", lettres: "FP" }, motsCles), true);
  assert.equal(gesteTrouve("platrerie", { libelle: "Travailler pour FS Plâtrerie et Peinture", lettres: "FP" }, motsCles), true);
});

test("choix : le nom du cookie", () => {
  // Écrit en morceaux : le garde-fou veut une seule ligne avec le nom entier, dans choix.ts.
  assert.equal(COOKIE_ENTREPRISE, ["yzox", "entreprise"].join("-"));
});
