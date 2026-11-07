import assert from "node:assert/strict";
import { test } from "node:test";
import { autreMetier, lotOwnership, procurementLots } from "./lots";

const FS_CHAUFFAGE = { id: "fs-chauffage", cfc: ["24"] };
const MS = { id: "ms", cfc: ["214"] };
const APS = { id: "aps", cfc: ["281"] };

const lot = (...codes: string[]) => codes.map((code) => ({ code, label: `Lot ${code}` }));

test("lots : votre métier quand un code commence par l'autre", () => {
  assert.deepEqual(lotOwnership(lot("242"), [FS_CHAUFFAGE]), { own: true, ownCode: "242", ownCompanyId: "fs-chauffage" });
  assert.deepEqual(lotOwnership(lot("23"), [{ id: "x", cfc: ["242"] }]), { own: false, ownCode: null, ownCompanyId: null });
  assert.equal(lotOwnership(lot("2"), [{ id: "x", cfc: ["24"] }]).own, false, "code d'un seul chiffre ignoré");
  assert.equal(lotOwnership(lot("24"), [{ id: "x", cfc: ["2"] }]).own, false, "code d'entreprise d'un seul chiffre ignoré");
  assert.deepEqual(lotOwnership(lot("271/283.2"), [{ id: "x", cfc: ["271"] }]), { own: true, ownCode: "271", ownCompanyId: "x" });
  assert.equal(lotOwnership(lot("271/283.2"), [{ id: "x", cfc: ["283.2"] }]).ownCode, "283.2");
  assert.equal(lotOwnership(lot("283.2"), [{ id: "x", cfc: ["283.3"] }]).own, false);
  assert.equal(lotOwnership(lot("281"), [{ id: "x", cfc: ["281.6"] }]).own, true);
  assert.deepEqual(lotOwnership([], [FS_CHAUFFAGE]), { own: false, ownCode: null, ownCompanyId: null });
  assert.deepEqual(lotOwnership(lot("242"), []), { own: false, ownCode: null, ownCompanyId: null });
});

test("lots : la première entreprise concernée (score décroissant) dont un code correspond", () => {
  assert.equal(lotOwnership(lot("23", "214", "281"), [FS_CHAUFFAGE, APS, MS]).ownCompanyId, "aps");
  assert.equal(lotOwnership(lot("23", "214", "281"), [MS, APS]).ownCompanyId, "ms");
  assert.equal(lotOwnership(lot("23", "214", "281"), [MS, APS]).ownCode, "214");
});

test("lots : un délai d'offre d'un autre métier est replié, pas une échéance sans lots officiels", () => {
  assert.equal(autreMetier({ type: "delai_offre", lot: { ...lot("23"), ...lotOwnership(lot("23"), [MS]) } }), true);
  assert.equal(autreMetier({ type: "delai_offre", lot: { ...lot("214"), ...lotOwnership(lot("214"), [MS]) } }), false);
  assert.equal(autreMetier({ type: "delai_offre" }), false, "sans lots officiels : une ligne");
  assert.equal(autreMetier({ type: "delai_offre", lot: null }), false);
  assert.equal(autreMetier({ type: "fin_enquete", lot: { own: false } }), false, "seul un délai d'offre se replie");
});

test("lots : codes officiels lus dans la réponse de simap, libellé français", () => {
  assert.deepEqual(
    procurementLots([
      { code: "242", label: { fr: "Installations de chauffage", de: "Heizungsanlagen" } },
      { code: "23", label: { de: "Elektroanlagen" } },
      { code: "", label: { fr: "Vide" } },
      "illisible",
    ]),
    [
      { code: "242", label: "Installations de chauffage" },
      { code: "23", label: "Elektroanlagen" },
    ],
  );
  assert.deepEqual(procurementLots(null), []);
});
