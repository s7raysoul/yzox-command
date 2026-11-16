import assert from "node:assert/strict";
import { test } from "node:test";
import { adresseDuDevis, adresseNouveauDevis, etatDuDevis, MOTS_ETAT, rangerLesDevis, remarqueLisible } from "./etat-devis";

const Q = "11111111-1111-4111-8111-111111111111";

test("adresses : la page d'un devis vit sous Chantiers, jamais sous /devis (pages du client)", () => {
  assert.equal(adresseDuDevis(Q), `/chantiers/devis/${Q}`);
  assert.equal(adresseNouveauDevis(), "/chantiers/devis/nouveau");
  assert.equal(adresseNouveauDevis({ projet: "p1", entreprise: "e1" }), "/chantiers/devis/nouveau?projet=p1&entreprise=e1");
  assert.ok(!adresseDuDevis(Q).startsWith("/devis"));
});

test("un seul mot par état", () => {
  assert.deepEqual(
    Object.values(MOTS_ETAT).map((m) => m.un),
    ["À finir", "À relancer", "Envoyé", "Signé", "Perdu"],
  );
});

const ligne = (statut: string | null, extra: Record<string, unknown> = {}) => ({
  devis: statut === "offre_deposee" ? null : { numero: "2026-001", statut: statut as never, ht: 1, ttc: null, prixManquants: 0 },
  sousEtat: statut,
  blocage: null,
  relanceAFaire: false,
  ...extra,
});

test("étape Devis rangée par état : chaque ligne une fois, dans l'ordre lu", () => {
  const lignes = [
    ligne("a_completer"),
    ligne("envoye"),
    ligne("lu", { blocage: "relance_due" }),
    ligne("pret"),
    ligne("offre_deposee"),
    ligne("lecture"),
    ligne("envoye", { relanceAFaire: true }),
  ];
  const g = rangerLesDevis(lignes);
  assert.deepEqual(g.a_finir, [lignes[0], lignes[3], lignes[5]]);
  assert.deepEqual(g.a_relancer, [lignes[2], lignes[6]]);
  assert.deepEqual(g.envoye, [lignes[1]]);
  assert.deepEqual(g.offre, [lignes[4]]);
  assert.equal(g.a_finir.length + g.a_relancer.length + g.envoye.length + g.offre.length, lignes.length);
});

const base = { sent_at: null, sent_version: null, version: 0, accepted_at: null, outcome: null, next_action_on: null };

test("état d'un devis sur sa page", () => {
  assert.deepEqual(etatDuDevis(base, "2026-11-17"), { etat: "a_finir", modifie: false });
  const parti = { ...base, sent_at: "2026-11-10T09:00:00Z", sent_version: 0, outcome: "devis", next_action_on: "2026-12-01" };
  assert.deepEqual(etatDuDevis(parti, "2026-11-17"), { etat: "envoye", modifie: false });
  assert.deepEqual(etatDuDevis({ ...parti, next_action_on: "2026-11-17" }, "2026-11-17"), { etat: "a_relancer", modifie: false });
  // Corrigé après l'envoi : à renvoyer.
  assert.deepEqual(etatDuDevis({ ...parti, version: 1 }, "2026-11-17"), { etat: "a_finir", modifie: true });
  assert.equal(etatDuDevis({ ...parti, accepted_at: "2026-11-12T18:00:00Z" }, "2026-11-17").etat, "signe");
  assert.equal(etatDuDevis({ ...parti, outcome: "gagne" }, "2026-11-17").etat, "signe");
  assert.equal(etatDuDevis({ ...parti, outcome: "perdu" }, "2026-11-17").etat, "perdu");
  // Abandonné avant l'envoi : perdu aussi.
  assert.equal(etatDuDevis({ ...base, outcome: "perdu" }, "2026-11-17").etat, "perdu");
});

test("remarque de l'IA lisible : sans reste technique", () => {
  assert.equal(remarqueLisible("Vérifier nb d'étages. ```Wait```"), "Vérifier nb d'étages.");
  assert.equal(remarqueLisible(null), "");
});
