import assert from "node:assert/strict";
import { test } from "node:test";
import { formatChf } from "./outcomes";
import { emptyStagesSentence, groupHeading, groupPipeline, lacksNextAction, nextActionChips, PIPELINE_ORDER, type PipelineItem } from "./pipeline";

function item(key: string, outcome: string, amount: number | null, kind: PipelineItem["kind"] = "devis", nextActionOn: string | null = null): PipelineItem {
  return { key, outcome, amount, nextActionOn, kind };
}

test("suivi : groupes dans l'ordre où l'argent attend, vides compris ; gagné et perdu à part", () => {
  const items = [
    item("a", "en_attente", 4200, "envoi", "2026-11-03"),
    item("b", "devis", 17915.5),
    item("c", "gagne", 210232.98),
    item("d", "perdu", 900),
    item("e", "visite", null, "envoi"),
    item("f", "devis", 0.1),
    item("g", "devis", 0.2),
    item("h", "", 300, "envoi"),
  ];
  const { groups, won, lost } = groupPipeline(items);
  assert.deepEqual(groups.map((g) => g.code), [...PIPELINE_ORDER]);
  assert.deepEqual(groups.map((g) => g.label), ["Devis envoyé", "Visite", "Réponse reçue", "En attente"]);
  assert.deepEqual(groups.map((g) => g.items.map((i) => i.key)), [["b", "f", "g"], ["e"], [], ["a", "h"]]);
  // Totaux exacts, au centime (0.1 + 0.2 sans erreur de flottant).
  assert.deepEqual(groups.map((g) => g.total), [17915.8, 0, 0, 4500]);
  assert.deepEqual(won.map((i) => i.key), ["c"]);
  assert.deepEqual(lost.map((i) => i.key), ["d"]);
});

test("suivi : en-tête de groupe, total exact et nom des affaires", () => {
  const heading = groupHeading("devis", [item("b", "devis", 17915.5)]);
  assert.deepEqual(heading, { label: "Devis envoyé", amount: 17915.5, count: "1 devis" });
  assert.equal(`${heading.label} : ${formatChf(heading.amount)} HT, ${heading.count}`, "Devis envoyé : CHF 17'915.50 HT, 1 devis");
  assert.equal(groupHeading("devis", [item("a", "devis", 1), item("b", "devis", 2)]).count, "2 devis");
  assert.equal(groupHeading("en_attente", [item("a", "en_attente", 1, "envoi")]).count, "1 envoi");
  assert.equal(groupHeading("en_attente", [item("a", "en_attente", 1, "envoi"), item("b", "en_attente", null, "envoi")]).count, "2 envois");
  assert.equal(groupHeading("visite", [item("a", "visite", 1, "envoi"), item("b", "visite", 2)]).count, "2 affaires");
  assert.equal(groupHeading("visite", [item("a", "visite", 1, "envoi"), item("b", "visite", 2)]).amount, 3);
});

test("suivi : étapes vides en une phrase", () => {
  assert.equal(emptyStagesSentence(["visite", "reponse", "en_attente"]), "Aucune affaire en visite, avec réponse reçue ou en attente.");
  assert.equal(emptyStagesSentence(["en_attente", "visite"]), "Aucune affaire en visite ou en attente.");
  assert.equal(emptyStagesSentence(["reponse"]), "Aucune affaire avec réponse reçue.");
  assert.equal(emptyStagesSentence([]), null);
});

test("suivi : puces de la prochaine action depuis un dimanche", () => {
  assert.deepEqual(nextActionChips("2026-11-01"), [
    { date: "2026-11-04", label: "Dans 3 jours" },
    { date: "2026-11-08", label: "Dans 1 semaine" },
    { date: "2026-11-15", label: "Dans 2 semaines" },
  ]);
  assert.equal(nextActionChips("2026-12-28")[2].date, "2027-01-11");
});

test("suivi : affaire ouverte sans prochaine action", () => {
  assert.equal(lacksNextAction(item("a", "devis", 1)), true);
  assert.equal(lacksNextAction(item("a", "devis", 1, "devis", "2026-11-04")), false);
  assert.equal(lacksNextAction(item("a", "gagne", 1)), false);
  assert.equal(lacksNextAction(item("a", "perdu", 1)), false);
  assert.equal(lacksNextAction(item("a", "en_attente", null, "envoi")), true);
});
