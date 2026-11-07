import assert from "node:assert/strict";
import { test } from "node:test";
import { filtrerEvenements, type EcheanceFiltrable } from "@/companies/choix";
import { ailleursAgenda, echeancesSemaine } from "./ailleurs";
import { autreMetier } from "./lots";

const MS = "c51ac66c-0f8a-44ec-8bf7-7813f5e5d631";
const FSC = "e6a3ea0c-4aeb-4835-b278-89026ceae0ee";
const FSP = "be3a8bb3-fef1-4d9b-9c30-4a367cd466dd";
const APS = "43b4f305-ae08-484f-b27f-cfa132c132b6";

const ENT_MS = { id: MS, cfcCodes: ["214", "224"] };
const ENT_FSC = { id: FSC, cfcCodes: ["24", "25"] };
const ENT_FSP = { id: FSP, cfcCodes: ["271"] };
const ENT_APS = { id: APS, cfcCodes: ["281"] };
const TOUTES = [ENT_MS, ENT_FSC, ENT_FSP, ENT_APS];

const TODAY = "2026-11-16";
type Echeance = EcheanceFiltrable & { date: string };

const lot = (code: string, ownCompanyId: string | null) => ({
  codes: [{ code, label: `Lot ${code}` }],
  own: ownCompanyId !== null,
  ownCode: ownCompanyId ? code : null,
  ownCompanyId,
});

const EVENTS: Echeance[] = [
  // Cas du 16 nov. pour FS Plâtrerie : lot d'automatismes (248) de FS Chauffage, chantier qui concerne aussi FS Plâtrerie.
  { uid: "bosson", type: "delai_offre", date: TODAY, companyIds: [FSC, FSP], lot: lot("248", FSC) },
  // Lot qu'aucune entreprise concernée n'a : replié dans « Toutes » aussi.
  { uid: "replie", type: "delai_offre", date: TODAY, companyIds: [MS, FSP], lot: lot("23", null) },
  { uid: "ms", type: "delai_offre", date: "2026-11-18", companyIds: [MS], lot: lot("214", MS) },
  { uid: "fin", type: "fin_enquete", date: TODAY, companyIds: [MS] },
  { uid: "fsc", type: "action", date: TODAY, companyIds: [FSC] },
  { uid: "cle", type: "date_cle", date: "2026-11-20", companyIds: [], pourEntreprises: [APS, FSP] },
  { uid: "sans", type: "document", date: "2026-11-19" },
];

const uids = (events: readonly { uid: string }[]) => events.map((e) => e.uid);

test("échéances : sans entreprise, « Cette semaine » est celle de v3.4 et rien n'est ailleurs", () => {
  const semaine = echeancesSemaine(EVENTS, null);
  assert.deepEqual(uids(semaine.lignes), uids(EVENTS.filter((e) => !autreMetier(e))));
  assert.equal(semaine.autreMetier, EVENTS.filter(autreMetier).length);
  assert.deepEqual(semaine.ailleurs, []);
  assert.deepEqual(ailleursAgenda(EVENTS, null), []);
});

test("échéances : un délai gardé mais replié pour l'entreprise, une ligne dans « Toutes », compte dans « Ailleurs » une fois", () => {
  const fsp = echeancesSemaine(EVENTS, ENT_FSP);
  assert.deepEqual(uids(fsp.lignes), ["cle"]);
  assert.deepEqual(uids(fsp.ailleurs), ["bosson", "ms", "fin", "fsc", "sans"], "le lot de FS Chauffage, « aujourd'hui » compris");
  assert.equal(fsp.ailleurs.filter((e) => e.date === TODAY).length, 3);
  assert.equal(fsp.autreMetier, 1, "seul le lot replié dans « Toutes » reste dit à part");
});

test("échéances : un délai replié dans « Toutes » n'est jamais compté ailleurs", () => {
  for (const entreprise of TOUTES) {
    assert.equal(uids(echeancesSemaine(EVENTS, entreprise).ailleurs).includes("replie"), false, entreprise.id);
    assert.equal(uids(ailleursAgenda(EVENTS, entreprise)).includes("replie"), false, entreprise.id);
  }
  // Gardé pour MS, replié pour elle comme pour toutes : dit dans « Et 1 délai d'offre d'un autre métier ».
  assert.equal(echeancesSemaine(EVENTS, ENT_MS).autreMetier, 1);
  assert.equal(echeancesSemaine(EVENTS, ENT_APS).autreMetier, 0);
});

test("échéances : rien de caché, rien dit deux fois, pour chaque entreprise", () => {
  const lignesToutes = echeancesSemaine(EVENTS, null).lignes;
  for (const entreprise of TOUTES) {
    const { lignes, autreMetier: autres, ailleurs } = echeancesSemaine(EVENTS, entreprise);
    const enLigne = new Set(uids(lignes));
    const comptees = new Set(uids(ailleurs));
    for (const event of lignesToutes) {
      assert.equal(enLigne.has(event.uid) !== comptees.has(event.uid), true, `${entreprise.id} : ${event.uid}`);
    }
    const gardees = filtrerEvenements(EVENTS, entreprise);
    assert.equal(lignes.length + autres + gardees.filter((e) => comptees.has(e.uid)).length, gardees.length);
  }
});

test("échéances : l'Agenda ne compte pas un délai gardé pour l'entreprise, visible replié à son jour", () => {
  assert.deepEqual(uids(ailleursAgenda(EVENTS, ENT_FSP)), ["ms", "fin", "fsc", "sans"]);
  assert.deepEqual(uids(ailleursAgenda(EVENTS, ENT_MS)), ["bosson", "fsc", "cle", "sans"]);
  // Sur la même période, « Cette semaine » ne compte en plus que ses délais repliés pour l'entreprise.
  for (const entreprise of TOUTES) {
    const agenda = new Set(uids(ailleursAgenda(EVENTS, entreprise)));
    const gardees = new Map(filtrerEvenements(EVENTS, entreprise).map((e) => [e.uid, e]));
    for (const event of echeancesSemaine(EVENTS, entreprise).ailleurs) {
      assert.equal(agenda.has(event.uid) || autreMetier(gardees.get(event.uid)!), true, `${entreprise.id} : ${event.uid}`);
    }
  }
});
