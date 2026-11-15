import assert from "node:assert/strict";
import { test } from "node:test";
import { previewMatches, type CompanyForMatch } from "./apercu";
import { diffMatches, formatTrades, isOutside, parseFicheOverride, parseIds, restoreDecision, sameInstant, sameJson, tradesAAjouter } from "./relecture";

const A = "32cf1e7c-05ef-45dc-b748-d73cc4737fbd";
const B = "68ea7073-ea24-4b27-89e4-f7dda360c149";

test("relecture : les identifiants d'une liste, sans doublon, commentaires ignorés", () => {
  assert.deepEqual(parseIds(`${A}, ${B.toUpperCase()}\n# Meyrin\n${A} # Pully encore`), { ids: [A, B], invalid: [] });
  assert.deepEqual(parseIds(`${A} pully 1234`), { ids: [A], invalid: ["pully", "1234"] });
  assert.deepEqual(parseIds(""), { ids: [], invalid: [] });
});

test("relecture : la sauvegarde doit être hors du dépôt", () => {
  assert.equal(isOutside("/tmp/erigo-relectures", "/Users/x/depot"), true);
  assert.equal(isOutside("/Users/x/depot-voisin/s", "/Users/x/depot"), true);
  assert.equal(isOutside("/Users/x/depot/sauvegardes", "/Users/x/depot"), false);
  assert.equal(isOutside("/Users/x/depot", "/Users/x/depot"), false);
});

test("relecture : fiche essayée à blanc", () => {
  assert.deepEqual(parseFicheOverride("Charpente=214, 224,283.4"), { company: "Charpente", codes: ["214", "224", "283.4"] });
  assert.equal(parseFicheOverride("Charpente"), null);
  assert.equal(parseFicheOverride("Charpente="), null);
});

test("relecture : codes notés, avec leur confiance", () => {
  assert.equal(formatTrades([]), "(aucun métier)");
  assert.equal(formatTrades([{ cfc: "283.4", confidence: "haute" }, { cfc: "271", confidence: "faible" }]), "283.4 haute, 271 faible");
});

const t = (cfc: string, confidence: "haute" | "moyenne" | "faible" = "moyenne", reason = "r") => ({ cfc, confidence, reason });

test("ajout seulement : on ne retient que les codes cités, absents de l'analyse, sans doublon", () => {
  const anciens = [t("25", "haute"), t("281", "moyenne"), t("282.4", "faible", "déjà là")];
  const reponse = [t("24", "haute"), t("281.6", "moyenne", "logements neufs"), t("282.4", "moyenne"), t("281.6", "haute"), t("271")];
  assert.deepEqual(tradesAAjouter(anciens, reponse, ["281.6", "282.4"]), [t("281.6", "moyenne", "logements neufs")]);
  assert.deepEqual(tradesAAjouter(anciens, [t("24"), t("271")], ["281.6", "282.4"]), [], "aucun code cité : rien");
  assert.deepEqual(tradesAAjouter([], [t("282.4", "faible"), t("281.6")], ["281.6", "282.4"]), [t("282.4", "faible"), t("281.6")]);
});

test("écarts de pertinence : gagnés, perdus, scores", () => {
  const m = (company_id: string, score: number) => ({ company_id, score, matched_cfc: ["x"] });
  assert.deepEqual(diffMatches([m("a", 2), m("b", 3)], [m("a", 3), m("c", 2)]), {
    gagnes: [m("c", 2)],
    perdus: [m("b", 3)],
    changes: [{ company_id: "a", avant: 2, apres: 3 }],
  });
  assert.deepEqual(diffMatches([m("a", 2)], [m("a", 2)]), { gagnes: [], perdus: [], changes: [] });
});

test("ajout seulement : aucune entreprise ne perd un chantier ni ne baisse de score (essais en nombre)", () => {
  // Générateur fixe : le test est le même à chaque passage.
  let seed = 20261115;
  const rand = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed % n;
  };
  const codes = ["24", "24.1", "25", "214", "271", "273", "281", "281.6", "282.4", "283", "283.4", "285"];
  const conf = ["haute", "moyenne", "faible"] as const;
  const pick = <T>(l: readonly T[], k: number) => Array.from({ length: k }, () => l[rand(l.length)]);
  const company = (id: string): CompanyForMatch => ({
    id,
    name: id,
    short_name: id,
    is_active: rand(5) > 0,
    cfc_codes: [...new Set(pick(codes, 1 + rand(3)))],
    cantons: pick(["VD", "GE", "FR", "NE"], 1 + rand(4)),
    project_sizes: pick(["petit", "moyen", "grand"], 1 + rand(3)),
    wants_public_tenders: rand(2) === 0,
    radius_km: rand(3) === 0 ? 20 : null,
    base_east: 2540000,
    base_north: 1150000 + rand(40000),
  });
  let gagnes = 0;
  for (let i = 0; i < 2000; i++) {
    const companies = ["a", "b", "c", "d", "e"].map(company);
    const project = { canton: pick(["VD", "GE"], 1)[0], kind: rand(2) ? "enquete" : "appel_offres", lv95_east: 2540000, lv95_north: 1160000, lat: 46.5 };
    const old = {
      error: null,
      is_relevant_work: rand(6) === 0 ? false : rand(2) === 0 ? null : true,
      size: rand(4) === 0 ? null : pick(["petit", "moyen", "grand"], 1)[0],
      trades: pick(codes, rand(5)).map((c) => t(c, pick(conf, 1)[0])),
    };
    const reponse = pick(codes, rand(6)).map((c) => t(c, pick(conf, 1)[0]));
    const ajout = pick(codes, 1 + rand(2));
    const merged = { ...old, trades: [...old.trades, ...tradesAAjouter(old.trades, reponse, ajout)] };
    const d = diffMatches(previewMatches(project, old, companies), previewMatches(project, merged, companies));
    assert.deepEqual(d.perdus, [], `essai ${i} : une entreprise perd le chantier`);
    assert.ok(d.changes.every((c) => c.apres > c.avant), `essai ${i} : un score baisse`);
    gagnes += d.gagnes.length + d.changes.length;
  }
  assert.ok(gagnes > 200, `les essais doivent aussi faire gagner des chantiers (${gagnes})`);
});

test("ajout seulement : la raison du métier ajouté est celle de l'IA, sans mention « relecture »", () => {
  assert.deepEqual(tradesAAjouter([], [t("281.6", "faible", "bureaux réaménagés : carrelage possible")], ["281.6"]), [
    t("281.6", "faible", "bureaux réaménagés : carrelage possible"),
  ]);
});

test("comparaisons : JSON sans ordre des clés, instants à la milliseconde", () => {
  assert.equal(sameJson([{ cfc: "25", reason: "r", confidence: "haute" }], [{ confidence: "haute", cfc: "25", reason: "r" }]), true);
  assert.equal(sameJson([{ cfc: "25" }, { cfc: "24" }], [{ cfc: "24" }, { cfc: "25" }]), false, "l'ordre des métiers compte");
  assert.equal(sameInstant("2026-11-15T18:00:00.123+00:00", "2026-11-15T18:00:00.123Z"), true);
  assert.equal(sameInstant("2026-11-06T18:14:59.09986+00:00", "2026-11-06T18:14:59.099+00:00"), true);
  assert.equal(sameInstant("2026-11-06T18:14:59.100+00:00", "2026-11-06T18:14:59.099+00:00"), false);
});

test("remise : seulement une ligne encore telle que la relecture l'a écrite", () => {
  const ancienne = { analyzed_at: "2026-11-06T10:00:00.000+00:00", trades: [t("281")] };
  const prevue = { analyzed_at: "2026-11-06T10:00:00.000+00:00", trades: [t("281"), t("281.6")] };
  const entry = { project_id: "p", ancienne: ancienne as never, prevue };
  assert.equal(restoreDecision(prevue, entry), "remettre");
  assert.equal(restoreDecision(ancienne, entry), "deja");
  assert.equal(restoreDecision({ ...prevue, trades: [t("24")] }, entry), "laisser");
  assert.equal(restoreDecision({ ...prevue, analyzed_at: "2026-11-16T05:00:00Z" }, entry), "laisser");
  assert.equal(restoreDecision(null, entry), "laisser", "ligne disparue : rien n'est recréé sans --forcer");
  assert.equal(restoreDecision(prevue, { ...entry, prevue: null }), "rien", "projet pas touché par la relecture");
  assert.equal(restoreDecision(null, { project_id: "p", ancienne: null, prevue }), "deja", "pas d'analyse avant, aucune maintenant");
});
